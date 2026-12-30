//! What the editor does when the page's process dies (#sjvrjnkk).
//!
//! The web view shows the last picture it had and takes no clicks, and the page
//! itself can say nothing any more. So the host hears of it, loads the page
//! again and lets it open the project it had. After several crashes in a row
//! it loads a light page that asks instead (`ui/crashed.html`).

use std::ffi::OsStr;
use std::process::Command;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Manager, State, Url, WebviewWindow};

use crate::commands::{data_dir, AppState};
use crate::recovery::{now_ms, recovery_path};
use crate::window_close::WindowClose;

/// Crashes this close together are a row.
pub const ROW_MS: u64 = 2 * 60 * 1000;
/// So many times in a row the page is loaded again without asking.
pub const RELOADS_IN_A_ROW: usize = 2;
const ASK_PAGE: &str = "/crashed.html";
/// Told to the page that asks when unsaved edits wait in a recovery copy.
const EDITS_KEPT: &str = "edits=kept";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NextStep {
    Reload,
    Ask,
    /// The page that asks has died as well: loading it again could go on forever.
    Nothing,
}

#[derive(Debug, Default)]
struct CrashLog {
    crashes: Vec<u64>,
    asking: bool,
    restarted: bool,
}

impl CrashLog {
    fn crashed(&mut self, now_ms: u64) -> NextStep {
        if self.asking {
            return NextStep::Nothing;
        }
        self.crashes
            .retain(|crash| now_ms.saturating_sub(*crash) < ROW_MS);
        self.crashes.push(now_ms);
        if self.crashes.len() > RELOADS_IN_A_ROW {
            self.asking = true;
            return NextStep::Ask;
        }
        self.restarted = true;
        NextStep::Reload
    }

    /// The artist asked for the editor again: the count starts anew.
    fn restart(&mut self) {
        *self = CrashLog {
            restarted: true,
            ..CrashLog::default()
        };
    }

    /// Whether the page is loading after a crash; true once for each.
    fn take_restarted(&mut self) -> bool {
        std::mem::take(&mut self.restarted)
    }
}

#[derive(Default)]
pub struct PageCrash {
    log: Mutex<CrashLog>,
    /// Where the editor's page is, told by its last start: WebKitGTK forgets
    /// the address together with the process.
    page: Mutex<Option<Url>>,
}

#[derive(Serialize)]
pub struct WindowRestart {
    /// The project that was open.
    project_path: Option<String>,
}

fn load(window: &WebviewWindow, page: &str, query: Option<&str>) -> tauri::Result<()> {
    window.state::<WindowClose>().page_gone();
    let known = window.state::<PageCrash>().page.lock().unwrap().clone();
    let mut url = match known {
        Some(url) => url,
        None => window.url()?,
    };
    url.set_path(page);
    url.set_query(query);
    url.set_fragment(None);
    window.navigate(url)
}

/// Saving and declining remove the copy, so one that is there holds edits.
fn edits_kept(app: &AppHandle) -> bool {
    app.state::<AppState>()
        .active_project_root()
        .is_some_and(|root| recovery_path(&data_dir(), &root).exists())
}

fn page_died(app: &AppHandle, reason: &str) {
    if app.state::<WindowClose>().page_gone() {
        eprintln!(
            "[vn-editor] the editor page's process ended ({reason}) as the window was closed"
        );
        return app.exit(0);
    }
    let step = app
        .state::<PageCrash>()
        .log
        .lock()
        .unwrap()
        .crashed(now_ms());
    eprintln!("[vn-editor] the editor page's process ended ({reason}): {step:?}");
    let app = app.clone();
    // Not from inside the web view's own callback.
    tauri::async_runtime::spawn(async move {
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        let loaded = match step {
            NextStep::Reload => load(&window, "/", None),
            NextStep::Ask => load(&window, ASK_PAGE, edits_kept(&app).then_some(EDITS_KEPT)),
            NextStep::Nothing => Ok(()),
        };
        if let Err(error) = loaded {
            eprintln!("[vn-editor] cannot load the page again: {error}");
        }
    });
}

/// A system that collects crash reports (Ubuntu's apport, systemd-coredump)
/// keeps a dead process around until its memory is written out: for the page
/// that is a minute of a frozen window before anybody hears of the crash. The
/// page's process inherits this limit: 1 is the kernel's sign to skip a report
/// that goes to a program (0 only means no file). `VN_EDITOR_CORE_DUMPS=1`
/// keeps the reports. Programs the editor opens get the old limit back, see
/// [`outside_command`].
pub fn skip_core_dumps() {
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("VN_EDITOR_CORE_DUMPS").is_some() {
            return;
        }
        let mut limit = libc::rlimit {
            rlim_cur: 0,
            rlim_max: 0,
        };
        // SAFETY: plain calls on a local struct; a failure leaves things as they were.
        unsafe {
            if libc::getrlimit(libc::RLIMIT_CORE, &mut limit) == 0 && limit.rlim_max >= 1 {
                CORE_LIMIT_BEFORE.get_or_init(|| limit.rlim_cur);
                limit.rlim_cur = 1;
                libc::setrlimit(libc::RLIMIT_CORE, &limit);
            }
        }
    }
}

/// The limit on crash reports the editor was started with.
#[cfg(target_os = "linux")]
static CORE_LIMIT_BEFORE: std::sync::OnceLock<libc::rlim_t> = std::sync::OnceLock::new();

/// A command for a program that is not the editor's own (the file manager, a
/// build): its crashes are reported the way the system does it.
pub fn outside_command(program: impl AsRef<OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    #[cfg(target_os = "linux")]
    if let Some(before) = CORE_LIMIT_BEFORE.get().copied() {
        use std::os::unix::process::CommandExt;
        // SAFETY: only async-signal-safe calls on a local struct.
        unsafe {
            command.pre_exec(move || {
                let mut limit = libc::rlimit {
                    rlim_cur: 0,
                    rlim_max: 0,
                };
                if libc::getrlimit(libc::RLIMIT_CORE, &mut limit) == 0 {
                    limit.rlim_cur = before;
                    libc::setrlimit(libc::RLIMIT_CORE, &limit);
                }
                Ok(())
            });
        }
    }
    command
}

/// Hear of the death of the main window's page.
pub fn watch(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    #[cfg(any(target_os = "linux", windows))]
    {
        let app = app.clone();
        window.with_webview(move |webview| platform::watch(&webview, app))?;
    }
    #[cfg(not(any(target_os = "linux", windows)))]
    let _ = window;
    Ok(())
}

#[cfg(target_os = "linux")]
mod platform {
    use webkit2gtk::{WebProcessTerminationReason, WebViewExt};

    pub fn watch(webview: &tauri::webview::PlatformWebview, app: tauri::AppHandle) {
        webview
            .inner()
            .connect_web_process_terminated(move |_, reason| {
                if reason != WebProcessTerminationReason::TerminatedByApi {
                    super::page_died(&app, &format!("{reason:?}"));
                }
            });
    }
}

#[cfg(windows)]
mod platform {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
    };
    use webview2_com::ProcessFailedEventHandler;

    /// The preview is a frame of another origin, with a process of its own:
    /// without it the page waits for the game forever. The other kinds either
    /// come back by themselves or (the whole browser) leave nothing to load.
    pub fn watch(webview: &tauri::webview::PlatformWebview, app: tauri::AppHandle) {
        let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            if let Some(args) = args {
                unsafe { args.ProcessFailedKind(&mut kind)? };
            }
            if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED
            {
                super::page_died(&app, &format!("kind {}", kind.0));
            } else if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED {
                eprintln!("[vn-editor] WebView2 itself has ended: the window cannot be reloaded");
            }
            Ok(())
        }));
        let mut token = 0;
        let added = unsafe {
            webview
                .controller()
                .CoreWebView2()
                .and_then(|core| core.add_ProcessFailed(&handler, &mut token))
        };
        if let Err(error) = added {
            eprintln!("[vn-editor] cannot watch the page's process: {error}");
        }
    }
}

/// Asked once by a page that starts: is it here again after a crash?
#[tauri::command(rename_all = "snake_case")]
pub fn window_restarted(
    window: WebviewWindow,
    crash: State<'_, PageCrash>,
    state: State<'_, AppState>,
) -> Option<WindowRestart> {
    if let Ok(url) = window.url() {
        *crash.page.lock().unwrap() = Some(url);
    }
    crash
        .log
        .lock()
        .unwrap()
        .take_restarted()
        .then(|| WindowRestart {
            project_path: state
                .active_project_root()
                .map(|root| root.to_string_lossy().to_string()),
        })
}

/// "Restart the window" on the page that asks.
#[tauri::command(async, rename_all = "snake_case")]
pub fn window_restart(app: AppHandle, crash: State<'_, PageCrash>) -> Result<(), String> {
    crash.log.lock().unwrap().restart();
    let window = app.get_webview_window("main").ok_or("no main window")?;
    load(&window, "/", None).map_err(|error| error.to_string())
}

/// "Close the editor" on the page that asks.
#[tauri::command(rename_all = "snake_case")]
pub fn editor_close(app: AppHandle) {
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn programs_the_editor_opens_keep_their_crash_reports() {
        fn core_limit(mut command: Command) -> String {
            let output = command.arg("/proc/self/limits").output().unwrap();
            String::from_utf8(output.stdout)
                .unwrap()
                .lines()
                .find(|line| line.starts_with("Max core file size"))
                .unwrap()
                .to_string()
        }
        let before = core_limit(Command::new("cat"));
        skip_core_dumps();
        let own = core_limit(Command::new("cat"));
        assert_eq!(core_limit(outside_command("cat")), before);
        // A system whose hard limit is 0 has nothing to skip.
        if CORE_LIMIT_BEFORE.get().is_some() {
            assert_eq!(own.split_whitespace().nth(4), Some("1"), "{own}");
        }
    }

    #[test]
    fn two_crashes_in_a_row_reload_and_the_third_asks() {
        let mut log = CrashLog::default();
        assert_eq!(log.crashed(1_000), NextStep::Reload);
        assert_eq!(log.crashed(2_000), NextStep::Reload);
        assert_eq!(log.crashed(1_000 + ROW_MS - 1), NextStep::Ask);
    }

    #[test]
    fn crashes_far_apart_always_reload() {
        let mut log = CrashLog::default();
        for crash in 0..10 {
            assert_eq!(log.crashed(crash * ROW_MS / 2), NextStep::Reload);
        }
    }

    #[test]
    fn the_page_that_asks_is_not_loaded_again() {
        let mut log = CrashLog::default();
        for _ in 0..3 {
            log.crashed(1_000);
        }
        assert_eq!(log.crashed(1_001), NextStep::Nothing);
        assert_eq!(log.crashed(1_001 + ROW_MS), NextStep::Nothing);
    }

    #[test]
    fn restarting_by_hand_starts_the_count_anew() {
        let mut log = CrashLog::default();
        for _ in 0..3 {
            log.crashed(1_000);
        }
        log.restart();
        assert!(log.take_restarted());
        assert_eq!(log.crashed(1_002), NextStep::Reload);
        assert_eq!(log.crashed(1_003), NextStep::Reload);
        assert_eq!(log.crashed(1_004), NextStep::Ask);
    }

    #[test]
    fn a_page_hears_of_a_restart_once() {
        let mut log = CrashLog::default();
        assert!(!log.take_restarted());
        log.crashed(1_000);
        assert!(log.take_restarted());
        assert!(!log.take_restarted());
    }
}
