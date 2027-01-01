//! Windows NSIS update channel. Public key must be pinned at build time.
use crate::err::{fail, R};
use crate::update::{latest_from, newer, REPO};
use ring::signature::{UnparsedPublicKey, ED25519};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};
fn error() -> crate::err::Fail {
    fail(
        "signedUpdate",
        "Không tải được bản đã ký. Kiểm tra gh auth, phiên bản và chữ ký OneX.",
    )
}
fn verify(key: &[u8], version: &str, bytes: &[u8], sig: &[u8]) -> R<()> {
    let hash = ring::digest::digest(&ring::digest::SHA256, bytes);
    let mut data = format!("OneXApis/onex-tools AI-Switch-Setup-{version}-x64.exe\n").into_bytes();
    data.extend_from_slice(hash.as_ref());
    UnparsedPublicKey::new(&ED25519, key)
        .verify(&data, sig)
        .map_err(|_| error())
}
fn gh() -> Command {
    let mut c = Command::new(r"C:\Program Files\GitHub CLI\gh.exe");
    crate::exec::hide_window(&mut c);
    c.env("GH_PROMPT_DISABLED", "1")
        .env("GH_HOST", "github.com");
    c
}
pub fn prepare(home: &Path, action: &str, current: &str) -> R<PathBuf> {
    if !cfg!(all(windows, target_arch = "x86_64")) {
        return Err(fail("signedUpdate", "Windows x64 only"));
    }
    let hex = option_env!("AISW_UPDATE_ED25519")
        .filter(|x| x.len() == 64 && x.is_ascii())
        .ok_or_else(|| {
            fail(
                "signedUpdate",
                "Bản này chưa được OneX cấu hình khoá xác minh. / Missing OneX signing key.",
            )
        })?;
    let key = (0..64)
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| error())?;
    let cache = home.join(".ai-switch/updates");
    let previous = cache.join("previous");
    let version = match action {
        "install" => {
            let out = gh()
                .args(["api", &format!("repos/{REPO}/releases?per_page=100")])
                .output()?;
            if !out.status.success() {
                return Err(error());
            }
            let release = latest_from(&serde_json::from_slice(&out.stdout)?).ok_or_else(error)?;
            if !newer(&release.version, current) {
                return Err(fail("current", "Đang dùng bản mới nhất / Up to date"));
            }
            release.version
        }
        "rollback" => {
            let v = fs::read_to_string(&previous).map_err(|_| error())?;
            if !newer(current, &v) {
                return Err(error());
            }
            v
        }
        _ => return Err(error()),
    };
    if !version.chars().all(|c| c.is_ascii_digit() || c == '.') {
        return Err(error());
    }
    let dir = cache.join(format!("{}-{}", std::process::id(), crate::now_ms()));
    fs::create_dir_all(&cache)?;
    fs::create_dir(&dir)?;
    let file = format!("AI-Switch-Setup-{version}-x64.exe");
    let sig = format!("{file}.sig");
    let out = gh()
        .current_dir(&dir)
        .args([
            "release",
            "download",
            &format!("ai-switch-v{version}"),
            "-R",
            REPO,
            "-p",
            &file,
            "-p",
            &sig,
        ])
        .output()?;
    if !out.status.success() {
        return Err(error());
    }
    let exe = dir.join(file);
    verify(&key, &version, &fs::read(&exe)?, &fs::read(dir.join(sig))?)?;
    if action == "install" {
        fs::write(previous, current)?
    }
    Ok(exe)
}
#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};
    #[test]
    fn signature_binds_version_and_bytes() {
        let k = Ed25519KeyPair::from_seed_unchecked(&[7; 32]).unwrap();
        let mut msg = b"OneXApis/onex-tools AI-Switch-Setup-1.0.0-x64.exe\n".to_vec();
        msg.extend_from_slice(ring::digest::digest(&ring::digest::SHA256, b"app").as_ref());
        let s = k.sign(&msg);
        let pk = k.public_key().as_ref();
        assert!(verify(pk, "1.0.0", b"app", s.as_ref()).is_ok());
        assert!(verify(pk, "1.0.1", b"app", s.as_ref()).is_err());
        assert!(verify(pk, "1.0.0", b"other", s.as_ref()).is_err());
    }
}
