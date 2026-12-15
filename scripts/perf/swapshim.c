#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

/* Count GLX buffer swaps for the native player benchmark.
 * Build: cc -shared -fPIC -O2 scripts/perf/swapshim.c -ldl -o dist/perf/swapshim.so
 * Run with: VN_SWAP_LOG=<file> LD_PRELOAD=<swapshim.so> <vn-player> ...
 * Each line is a CLOCK_MONOTONIC timestamp in seconds (nanosecond precision).
 */
static FILE *log_file = NULL;
static void *(*real_dlsym_fn)(void *, const char *) = NULL;
static void (*real_swap)(void *, unsigned long) = NULL;
static void *gl_handle = NULL;

static void log_swap(void) {
    if (!log_file) {
        const char *path = getenv("VN_SWAP_LOG");
        if (!path) {
            return;
        }
        log_file = fopen(path, "a");
        if (!log_file) {
            return;
        }
        setvbuf(log_file, NULL, _IONBF, 0);
    }
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    fprintf(log_file, "%ld.%09ld\n", (long)ts.tv_sec, ts.tv_nsec);
    fflush(log_file);
}

static void (*resolve_swap(void))(void *, unsigned long) {
    if (!real_swap) {
        if (!gl_handle) {
            gl_handle = dlopen("libGL.so.1", RTLD_LAZY | RTLD_GLOBAL);
        }
        if (!gl_handle) {
            gl_handle = dlopen("libGLX.so.0", RTLD_LAZY | RTLD_GLOBAL);
        }
        if (gl_handle) {
            real_swap = (void (*)(void *, unsigned long))real_dlsym_fn(gl_handle, "glXSwapBuffers");
        }
    }
    return real_swap;
}

static void hook_swap(void *dpy, unsigned long drawable) {
    log_swap();
    void (*real)(void *, unsigned long) = resolve_swap();
    if (real) {
        real(dpy, drawable);
    }
}

void *dlsym(void *handle, const char *symbol) {
    if (!real_dlsym_fn) {
        real_dlsym_fn = (void *(*)(void *, const char *))dlvsym(RTLD_NEXT, "dlsym", "GLIBC_2.2.5");
    }
    if (symbol && strcmp(symbol, "glXSwapBuffers") == 0) {
        return (void *)hook_swap;
    }
    return real_dlsym_fn(handle, symbol);
}
