//! Query the CLI's local app-server transport. Only window metrics leave this module.
use super::*;
use crate::exec::{build_command, hide_window};
use std::io::{BufRead, BufReader, Read, Write};
use std::process::Stdio;
use std::sync::{mpsc, Mutex};
use std::time::Duration;
static QUERY: Mutex<()> = Mutex::new(());

fn limits(result: &Value) -> Vec<UsageWindow> {
    let bucket = result["rateLimitsByLimitId"]
        .get("codex")
        .unwrap_or(&result["rateLimits"]);
    let window = |k: &str| {
        let w = &bucket[k];
        json!({"used_percent":w["usedPercent"],"window_minutes":w["windowDurationMins"],"resets_at":w["resetsAt"]})
    };
    codex_usage(
        &json!({"limit_id":bucket["limitId"],"primary":window("primary"),"secondary":window("secondary")}),
    )
}

fn exchange(
    input: impl Read,
    mut out: impl Write,
    email: &str,
) -> Result<(Vec<UsageWindow>, Option<bool>), &'static str> {
    let mut reader = BufReader::new(input.take(4 * 1024 * 1024));
    let mut rpc = |id: i64, method: &str, params: Value| -> Result<Value, &'static str> {
        writeln!(out, "{}", json!({"method":method,"id":id,"params":params}))
            .map_err(|_| "transport")?;
        out.flush().map_err(|_| "transport")?;
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line).map_err(|_| "transport")? == 0 {
                return Err("transport");
            }
            let Ok(v) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if v["id"].as_i64() != Some(id) || v.get("method").is_some() {
                continue;
            }
            if let Some(err) = v.get("error") {
                let msg = err["message"].as_str().unwrap_or("").to_ascii_lowercase();
                return Err(if err["code"] == -32601 {
                    "unsupported"
                } else if msg.contains("401")
                    || msg.contains("login")
                    || msg.contains("unauthorized")
                {
                    "signin"
                } else if msg.contains("429") {
                    "busy"
                } else {
                    "server"
                });
            }
            if id == 1 {
                writeln!(out, "{}", json!({"method":"initialized"})).map_err(|_| "transport")?;
            }
            return Ok(v["result"].clone());
        }
    };
    rpc(
        1,
        "initialize",
        json!({"clientInfo":{"name":"ai_switch","title":"AI Switch","version":env!("CARGO_PKG_VERSION")}}),
    )?;
    let account = rpc(2, "account/read", json!({"refreshToken":false}))?;
    if account["account"]["type"] != "chatgpt" {
        return Err("signin");
    }
    if !account["account"]["email"]
        .as_str()
        .is_some_and(|s| s.eq_ignore_ascii_case(email))
    {
        return Err("mismatch");
    }
    let result = rpc(3, "account/rateLimits/read", Value::Null)?;
    let windows = limits(&result);
    if windows.is_empty() {
        return Err("empty");
    }
    Ok((windows, result["ordinaryUsageAllowed"].as_bool()))
}

impl Core {
    pub fn refresh_codex_limits(&self, name: &str) -> R<()> {
        self.codex_permission(name).map(|_| ())
    }
    pub fn codex_permission(&self, name: &str) -> R<Option<bool>> {
        let error = |code: &str| {
            fail(
                code,
                "Không lấy được hạn mức Codex. / Could not refresh Codex usage.",
            )
        };
        self.check_name(name)?;
        let _lock = QUERY.lock().map_err(|_| error("busy"))?;
        let policy = crate::policy::load_policy(crate::policy::policy_path(&self.env)).policy;
        if policy.disable_health_check || policy.disable_providers.iter().any(|p| p == "codex") {
            return Err(error("policyOff"));
        }
        let dir = self.pdir("codex", name)?;
        let (id, email, plan) = self.meta_of("codex", &dir);
        if id.is_none() || email.is_empty() || plan == "api" {
            return Err(error("unsupported"));
        }
        let active = self.active_profile("codex").as_deref() == Some(name);
        // Use the saved profile directly when inactive. Do not mark it as used or change the main login.
        let home = if active {
            self.provider("codex")?.files[0]
                .1
                .parent()
                .ok_or_else(|| error("missing"))?
                .to_owned()
        } else {
            dir.clone()
        };
        let bin = resolve_bin("codex", "codex", &self.env).ok_or_else(|| error("missing"))?;
        let mut cmd = build_command(&bin, &["app-server".into()]).map_err(|_| error("missing"))?;
        hide_window(&mut cmd);
        cmd.env_clear()
            .envs(self.env.iter().filter(|(k, _)| {
                let key = k.to_ascii_uppercase();
                !key.starts_with("CODEX_")
                    && !key.starts_with("OPENAI_")
                    && !key.starts_with("AISW_")
                    && !key.starts_with("ANTHROPIC_")
            }))
            .env("CODEX_HOME", &home)
            .current_dir(std::env::temp_dir())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let mut child = cmd.spawn().map_err(|_| error("missing"))?;
        let (tx, rx) = mpsc::sync_channel(1);
        let input = child.stdout.take().unwrap();
        let output = child.stdin.take().unwrap();
        std::thread::spawn(move || {
            let _ = tx.send(exchange(input, output, &email));
        });
        let response = rx.recv_timeout(Duration::from_secs(20));
        let _ = child.kill();
        let _ = child.wait();
        let (windows, allowed) = response.map_err(|_| error("timeout"))?.map_err(error)?;
        if self.meta_of("codex", &dir).0 != id
            || (active && self.active_profile("codex").as_deref() != Some(name))
        {
            return Err(error("mismatch"));
        }
        let at = now();
        if !windows.iter().any(|w| w.resets_at > at) {
            return Err(error("empty"));
        }
        self.record_usage("codex", name, &windows, "app-server", at)?;
        Ok(allowed)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_only_selected_account_and_bucket() {
        let data=concat!(
 "{\"id\":1,\"result\":{}}\n",
 "{\"method\":\"notice\"}\n",
 "{\"id\":2,\"result\":{\"account\":{\"type\":\"chatgpt\",\"email\":\"me@example.org\"}}}\n",
 "{\"id\":3,\"result\":{\"rateLimitsByLimitId\":{\"codex\":{\"primary\":{\"usedPercent\":12,\"windowDurationMins\":300,\"resetsAt\":2000000000},\"secondary\":{\"usedPercent\":39,\"windowDurationMins\":10080,\"resetsAt\":2000000001}}}}}\n");
        let mut sent = vec![];
        let (v, _) = exchange(data.as_bytes(), &mut sent, "ME@example.org").unwrap();
        assert_eq!(v.len(), 2);
        assert_eq!(v[0].pct, 12.0);
        assert_eq!(v[1].key, "seven_day");
        assert!(!String::from_utf8(sent).unwrap().contains("turn/start"));
        assert_eq!(
            exchange(data.as_bytes(), vec![], "other@example.org").unwrap_err(),
            "mismatch"
        );
        assert!(limits(&json!({"rateLimits":{"limitId":"review","primary":{"windowDurationMins":300,"usedPercent":80,"resetsAt":2000000000}}})).is_empty());
    }
}
