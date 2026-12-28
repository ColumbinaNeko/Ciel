//! Opt-in, editor-only tosu subset. No file paths or filesystem access.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tungstenite::{
    handshake::server::{create_response, write_response, Request},
    protocol::{Role, WebSocketConfig},
    Message, WebSocket,
};

const ADDRESS: &str = "127.0.0.1:24100";
const TOSU_ADDRESS: &str = "127.0.0.1:24050";
static SERVER: Mutex<Option<Server>> = Mutex::new(None);
struct Server {
    default_port: bool,
    shared: Arc<Shared>,
    thread: thread::JoinHandle<()>,
}
#[derive(Default)]
struct Shared {
    stopped: AtomicBool,
    data: Mutex<Snapshot>,
}
#[derive(Default)]
struct Snapshot {
    text: Arc<String>,
    image: Arc<Vec<u8>>,
    frame: Value,
    updated: Option<Instant>,
}

fn chart(text: &str) -> Value {
    let mut section = "";
    let mut meta = std::collections::HashMap::new();
    let (mut first, mut last, mut count, mut holds) = (i64::MAX, 0, 0, 0);
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') {
            section = line;
            continue;
        }
        match section {
            "[Metadata]" | "[Difficulty]" => {
                if let Some((k, v)) = line.split_once(':') {
                    meta.insert(k.trim(), v.trim());
                }
            }
            "[HitObjects]" => {
                let mut fields = line.split(',');
                let Some(t) = fields.nth(2).and_then(|v| v.parse::<i64>().ok()) else {
                    continue;
                };
                let is_hold = fields
                    .next()
                    .and_then(|v| v.parse::<u32>().ok())
                    .unwrap_or(0)
                    & 128
                    != 0;
                first = first.min(t);
                last = last.max(t);
                count += 1;
                if is_hold {
                    holds += 1;
                    if let Some(end) = fields
                        .nth(1)
                        .and_then(|s| s.split(':').next()?.parse::<i64>().ok())
                    {
                        last = last.max(end)
                    }
                }
            }
            _ => {}
        }
    }
    let get = |k: &str| meta.get(k).copied().unwrap_or("");
    let num = |k: &str| get(k).parse::<f64>().unwrap_or(0.);
    let hash = format!("{:x}", md5::compute(text));
    let file = format!("{hash}.osu");
    json!({"client":"lazer","state":{"number":5,"name":"selectSong"},"game":{"focused":true},
 "beatmap":{"id":get("BeatmapID").parse::<i64>().unwrap_or(0),"set":get("BeatmapSetID").parse::<i64>().unwrap_or(0),"md5":hash,"checksum":hash,
 "title":get("Title"),"artist":get("Artist"),"titleUnicode":get("TitleUnicode"),"artistUnicode":get("ArtistUnicode"),"mapper":get("Creator"),"version":get("Version"),"mode":{"number":3,"name":"mania"},
 "stats":{"cs":{"original":num("CircleSize"),"converted":num("CircleSize")},"od":{"original":num("OverallDifficulty"),"converted":num("OverallDifficulty")},"objects":{"total":count,"circles":count-holds,"holds":holds}},
 "time":{"firstObject":if count==0{0}else{first},"lastObject":last}},
 "folders":{"beatmap":"Ciel"},"files":{"beatmap":file},"directPath":{"beatmapFile":format!("Ciel/{file}")}})
}

#[derive(serde::Deserialize)]
pub struct Update {
    text: Option<String>,
    image: Option<String>,
    live: u64,
    length: u64,
    rate: f64,
    playing: bool,
    clear: bool,
}

#[tauri::command]
pub fn ciel_relay(update: Option<Update>) -> Result<bool, String> {
    let mut server = SERVER.lock().unwrap();
    let Some(u) = update else {
        if let Some(s) = server.take() {
            s.shared.stopped.store(true, Ordering::Release);
            let _ = s.thread.join();
        }
        return Ok(false);
    };
    if server
        .as_ref()
        .is_some_and(|s| s.shared.stopped.load(Ordering::Acquire))
    {
        if let Some(old) = server.take() {
            let _ = old.thread.join();
        }
    }
    if server.is_none() && !u.clear {
        return Err("Relay stopped".into());
    }
    if server.is_none() {
        let listeners = bind_ports(ADDRESS, TOSU_ADDRESS).map_err(|e| e.to_string())?;
        let default_port = listeners.len() == 2;
        let shared = Arc::new(Shared::default());
        let state = shared.clone();
        let thread = thread::spawn(move || listen(listeners, state));
        *server = Some(Server {
            shared,
            thread,
            default_port,
        });
    }
    let mut d = server.as_ref().unwrap().shared.data.lock().unwrap();
    if u.clear {
        *d = Snapshot::default();
        d.frame = json!({"state":{"number":0,"name":"menu"},"client":"lazer"});
    }
    if let Some(text) = u.text {
        d.frame = chart(&text);
        d.text = Arc::new(text);
    }
    if let Some(image) = u.image {
        let bytes = STANDARD.decode(image).unwrap_or_default();
        d.image = Arc::new(bytes);
    }
    if !d.text.is_empty() {
        let has_bg = !d.image.is_empty();
        let f = &mut d.frame;
        f["files"]["background"] = json!(if has_bg { "background.jpg" } else { "" });
        f["beatmap"]["time"]["live"] = json!(u.live);
        f["beatmap"]["time"]["mp3Length"] = json!(u.length);
        f["game"]["paused"] = json!(!u.playing);
        let (name, number) = if u.rate > 1.0 {
            ("DT", 64)
        } else if u.rate < 1.0 {
            ("HT", 256)
        } else {
            ("NM", 0)
        };
        // MMA consumes arbitrary rates through lazer's speed_change setting.
        let array = if number == 0 {
            json!([])
        } else {
            json!([{"acronym":name,"settings":{"speed_change":u.rate}}])
        };
        let mods = json!({"rate":u.rate,"number":number,"name":name,"array":array,"checksum":format!("{:x}",md5::compute(array.to_string()))});
        f["menu"] = json!({"mods":mods});
        f["play"] = json!({"mods":mods});
    }
    d.updated = Some(Instant::now());
    Ok(server.as_ref().unwrap().default_port)
}

// Keep the dedicated port even when another program already owns the tosu port.
fn bind_ports(primary: &str, compat: &str) -> std::io::Result<Vec<TcpListener>> {
    let mut listeners = vec![TcpListener::bind(primary)?];
    if let Ok(listener) = TcpListener::bind(compat) {
        listeners.push(listener);
    }
    for listener in &listeners {
        listener.set_nonblocking(true)?;
    }
    Ok(listeners)
}
fn listen(listeners: Vec<TcpListener>, s: Arc<Shared>) {
    while !s.stopped.load(Ordering::Acquire) {
        if s.data
            .lock()
            .unwrap()
            .updated
            .is_some_and(|t| t.elapsed() > Duration::from_secs(30))
        {
            s.stopped.store(true, Ordering::Release);
            break;
        }
        for listener in &listeners {
            match listener.accept() {
                Ok((stream, _)) if Arc::strong_count(&s) < 18 => {
                    let state = s.clone();
                    thread::spawn(move || {
                        let _ = serve(stream, state);
                    });
                }
                _ => {}
            }
        }
        thread::sleep(Duration::from_millis(20));
    }
}
fn local(value: &str) -> bool {
    let Some(addr) = value
        .strip_prefix("http://")
        .or_else(|| value.strip_prefix("https://"))
    else {
        return false;
    };
    ["localhost", "127.0.0.1", "[::1]"].iter().any(|host| {
        addr == *host
            || addr
                .strip_prefix(host)
                .and_then(|v| v.strip_prefix(':'))
                .is_some_and(|p| p.parse::<u16>().is_ok())
    })
}
fn serve(mut stream: TcpStream, s: Arc<Shared>) -> Result<(), Box<dyn std::error::Error>> {
    stream.set_read_timeout(Some(Duration::from_secs(2)))?;
    stream.set_write_timeout(Some(Duration::from_secs(2)))?;
    let mut buf = [0; 8192];
    let mut used = 0;
    let start = Instant::now();
    while !buf[..used].windows(4).any(|w| w == b"\r\n\r\n") {
        let n = stream.read(&mut buf[used..])?;
        if n == 0 || start.elapsed() > Duration::from_secs(3) {
            return Ok(());
        }
        used += n;
    }
    let mut headers = [httparse::EMPTY_HEADER; 48];
    let mut req = httparse::Request::new(&mut headers);
    if !req.parse(&buf[..used])?.is_complete() {
        return Ok(());
    }
    let header = |k: &str| {
        req.headers
            .iter()
            .find(|h| h.name.eq_ignore_ascii_case(k))
            .map(|h| std::str::from_utf8(h.value).unwrap_or(""))
    };
    let address = stream.local_addr()?;
    let host = header("host").unwrap_or("");
    if req.method != Some("GET")
        || !(host == address.to_string() || host == format!("localhost:{}", address.port()))
        || header("origin").is_some_and(|v| !local(v))
        || s.stopped.load(Ordering::Acquire)
    {
        stream.write_all(
            b"HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
        )?;
        return Ok(());
    }
    let path = req.path.unwrap_or("").split('?').next().unwrap();
    if path == "/websocket/v2" {
        let mut builder = Request::builder().uri(path);
        for h in req.headers.iter() {
            builder = builder.header(h.name, h.value);
        }
        let response = create_response(&builder.body(())?)?;
        write_response(&mut stream, &response)?;
        let config = WebSocketConfig::default()
            .max_frame_size(Some(4096))
            .max_message_size(Some(4096));
        let mut ws = WebSocket::from_raw_socket(stream, Role::Server, Some(config));
        ws.get_mut()
            .set_read_timeout(Some(Duration::from_millis(10)))?;
        while !s.stopped.load(Ordering::Acquire) {
            let msg = s.data.lock().unwrap().frame.to_string();
            ws.send(Message::text(msg))?;
            match ws.read() {
                Ok(Message::Close(_)) => break,
                Err(tungstenite::Error::Io(e))
                    if matches!(
                        e.kind(),
                        std::io::ErrorKind::TimedOut | std::io::ErrorKind::WouldBlock
                    ) => {}
                Err(_) => break,
                _ => {}
            }
            thread::sleep(Duration::from_millis(90));
        }
        return Ok(());
    }
    let (text, image, frame) = {
        let d = s.data.lock().unwrap();
        (d.text.clone(), d.image.clone(), d.frame.to_string())
    };
    let (code, mime, body) = match path {
        "/json/v2" => ("200 OK", "application/json", frame.as_bytes()),
        "/files/beatmap/file" if !text.is_empty() => {
            ("200 OK", "text/plain; charset=utf-8", text.as_bytes())
        }
        "/files/beatmap/background" if !image.is_empty() => {
            ("200 OK", "image/jpeg", image.as_slice())
        }
        _ => ("404 Not Found", "text/plain", &b""[..]),
    };
    write!(stream,"HTTP/1.1 {code}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n",body.len())?;
    stream.write_all(body)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn occupied_default_does_not_break_dedicated_port() {
        let busy = TcpListener::bind("127.0.0.1:0").unwrap();
        let listeners = bind_ports("127.0.0.1:0", &busy.local_addr().unwrap().to_string()).unwrap();
        assert_eq!(listeners.len(), 1);
    }
    #[test]
    fn live_relay() {
        let listeners = bind_ports("127.0.0.1:0", "127.0.0.1:0").unwrap();
        let addr = listeners[0].local_addr().unwrap();
        let compat = listeners[1].local_addr().unwrap();
        let shared = Arc::new(Shared::default());
        let state = shared.clone();
        *SERVER.lock().unwrap() = Some(Server {
            default_port: true,
            shared,
            thread: thread::spawn(move || listen(listeners, state)),
        });
        let text=include_str!("../../debug/Songs/1973212 Street - Theoi/Street - Theoi (Saemitsu) [Stage 4 Pantodynamos].osu");
        let update = |text: Option<String>, clear| {
            Some(Update {
                text,
                image: None,
                live: 4321,
                length: 175658,
                rate: 1.25,
                playing: true,
                clear,
            })
        };
        ciel_relay(update(Some(text.into()), true)).unwrap();
        let get = |path: &str, origin: &str| {
            let mut c = TcpStream::connect(addr).unwrap();
            c.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
            write!(
                c,
                "GET {path} HTTP/1.1\r\nHost: {addr}\r\nOrigin: {origin}\r\n\r\n"
            )
            .unwrap();
            let mut response = String::new();
            c.read_to_string(&mut response).unwrap();
            response
        };
        let origin = "http://127.0.0.1:24061";
        assert!(get("/files/beatmap/file", origin).ends_with(text));
        assert!(get("/json/v2", "http://localhost.example").contains("403 Forbidden"));
        assert!(get("/files/beatmap/../foo", origin).contains("404 Not Found"));
        let c = TcpStream::connect(compat).unwrap();
        c.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        let (mut ws, _) = tungstenite::client(
            format!("ws://localhost:{}/websocket/v2?l=MMA", compat.port()).as_str(),
            c,
        )
        .unwrap();
        let frame: Value = serde_json::from_str(ws.read().unwrap().to_text().unwrap()).unwrap();
        assert_eq!(frame["beatmap"]["title"], "Theoi");
        assert_eq!(frame["beatmap"]["time"]["live"], 4321);
        assert_eq!(frame["menu"]["mods"]["rate"], 1.25);
        ciel_relay(update(
            Some(text.replace("Title:Theoi", "Title:Draft")),
            false,
        ))
        .unwrap();
        let response = get("/json/v2", origin);
        let next: Value = serde_json::from_str(response.split_once("\r\n\r\n").unwrap().1).unwrap();
        assert_ne!(next["beatmap"]["checksum"], frame["beatmap"]["checksum"]);
        ciel_relay(update(None, true)).unwrap();
        assert!(get("/files/beatmap/file", origin).contains("404 Not Found"));
        ciel_relay(None).unwrap();
        assert!(TcpStream::connect(addr).is_err());
        assert!(TcpStream::connect(compat).is_err());
    }
}
