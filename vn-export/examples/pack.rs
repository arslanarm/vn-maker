//! Tiny CLI used by the build/smoke scripts: `pack <project-dir> <game.vnb>`.

use std::process::ExitCode;

fn main() -> ExitCode {
    let mut args = std::env::args().skip(1);
    let (Some(input), Some(output)) = (args.next(), args.next()) else {
        eprintln!("usage: pack <project-dir> <game.vnb>");
        return ExitCode::from(2);
    };
    match vn_export::pack_project_dir(&input) {
        Ok(bytes) => match std::fs::write(&output, &bytes) {
            Ok(()) => {
                println!("packed {input} -> {output} ({} bytes)", bytes.len());
                ExitCode::SUCCESS
            }
            Err(error) => {
                eprintln!("cannot write {output}: {error}");
                ExitCode::from(1)
            }
        },
        Err(error) => {
            eprintln!("error: {error}");
            ExitCode::from(1)
        }
    }
}
