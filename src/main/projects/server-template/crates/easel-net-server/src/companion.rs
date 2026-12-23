//! Lets a game on this computer host. A browser cannot take connections, so `app.network.host()`
//! asks this program to run the server for it. It listens on the computer itself only.

use crate::app::App;
use crate::config::Config;
use crate::server::Server;
use easel_net::packet::{decode, encode};
use easel_net::websocket::{Accepted, Listener, Socket, WebSocketServer};
use easel_net::{Channel, Packet, Result, ServerTransport};
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

/// How long a game may take to say what it wants.
const REQUEST_TIME: Duration = Duration::from_secs(10);
const POLL_TIME: Duration = Duration::from_millis(5);

#[derive(Debug, PartialEq)]
pub(crate) struct CompanionOptions {
    pub port: u16,
    /// Pages that may host, besides those of this computer.
    pub origins: Vec<String>,
    /// Whether to end with the program that started this one.
    pub is_child: bool,
}

impl Default for CompanionOptions {
    fn default() -> Self {
        Self {
            port: 7770,
            origins: Vec::new(),
            is_child: false,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "t", rename_all = "kebab-case", rename_all_fields = "camelCase")]
enum Request {
    Host {
        /// Whether others on the network can join, at the `listen` address of `server.json`.
        #[serde(default)]
        lan: bool,
        #[serde(default)]
        relay: Option<String>,
        #[serde(default)]
        scene: Option<String>,
        #[serde(default)]
        max_players: Option<usize>,
    },
}

#[derive(Debug, Serialize)]
#[serde(tag = "t", rename_all = "kebab-case")]
enum Answer {
    /// The server runs for as long as the game stays connected here.
    Hosted {
        address: String,
        invites: Vec<String>,
    },
    Failed {
        reason: String,
    },
}

pub(crate) fn run(app: App, config: Config, options: CompanionOptions) -> Result<()> {
    if options.is_child {
        thread::spawn(|| {
            // The other end closes when the parent ends, however that happens.
            let _ = std::io::stdin().read_to_end(&mut Vec::new());
            std::process::exit(0);
        });
    }
    let origins = options.origins;
    let check = Arc::new(move |origin: Option<&str>| may_connect(origin, &origins));
    let listener = Listener::bind(&format!("127.0.0.1:{}", options.port), check)?;
    println!("Games on this computer can host now, over port {}", listener.port());
    loop {
        while let Some(accepted) = listener.accept() {
            let (app, config) = (app.clone(), config.clone());
            thread::spawn(move || serve(accepted, &app, config));
        }
        thread::sleep(POLL_TIME);
    }
}

/// Keeps other web pages that are open in a browser from starting servers.
fn may_connect(origin: Option<&str>, allowed: &[String]) -> bool {
    let Some(origin) = origin else {
        return true; // a program, not a page
    };
    if origin == "file://" || allowed.iter().any(|a| a.trim_end_matches('/') == origin) {
        return true;
    }
    let host = origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"));
    let Some(host) = host else {
        return false;
    };
    let host = match host.rsplit_once(':') {
        Some((name, port)) if port.chars().all(|c| c.is_ascii_digit()) => name,
        _ => host,
    };
    matches!(host, "localhost" | "127.0.0.1" | "[::1]")
}

fn serve(accepted: Accepted, app: &App, config: Config) {
    let mut socket = accepted.socket;
    let Some(request) = wait_for_request(&mut socket) else {
        return socket.close_and_wait("The game did not say what it wants.");
    };
    match host(app, config, request) {
        Ok((mut server, address)) => {
            let invites = server.addresses();
            println!("Hosting at {address}");
            answer(&mut socket, &Answer::Hosted { address, invites });
            server.run(|| socket.receive(&mut Vec::new()));
            server.close("The host left.");
            println!("The host left");
        }
        Err(error) => {
            let reason = error.to_string();
            eprintln!("Cannot host: {reason}");
            answer(&mut socket, &Answer::Failed { reason });
            socket.close_and_wait("");
        }
    }
}

fn wait_for_request(socket: &mut Socket) -> Option<Request> {
    let end = Instant::now() + REQUEST_TIME;
    let mut packets = Vec::new();
    while packets.is_empty() {
        if Instant::now() > end || !socket.receive(&mut packets) {
            return None;
        }
        thread::sleep(POLL_TIME);
    }
    match decode(&packets[0]) {
        Ok(Packet::Message(request)) => Some(request),
        _ => None,
    }
}

fn answer(socket: &mut Socket, answer: &Answer) {
    socket.send(Channel::Reliable, &encode(answer));
}

/// Starts what was asked for. Gives the server, and its address for the game of the host.
fn host(app: &App, mut config: Config, request: Request) -> Result<(Server, String)> {
    let Request::Host {
        lan,
        relay,
        scene,
        max_players,
    } = request;
    if let Some(scene) = scene {
        config.scene = scene;
    }
    if let Some(count) = max_players {
        config.max_players = count;
    }
    // The game of the host always goes this way, so it is there without any network.
    let local = WebSocketServer::bind("127.0.0.1:0")?;
    let address = format!("ws://127.0.0.1:{}", local.port());
    let mut transports: Vec<Box<dyn ServerTransport>> = vec![Box::new(local)];
    if lan {
        transports.push(Box::new(WebSocketServer::bind(&config.listen)?));
    }
    if let Some(relay) = relay {
        return Err(format!("This server has no relay \"{relay}\"").into());
    }
    Ok((app.server(&config, transports)?, address))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_lets_pages_of_this_computer_host() {
        let allowed = ["https://example.com/".to_string()];
        for origin in [
            None,
            Some("http://localhost:5173"),
            Some("https://127.0.0.1"),
            Some("http://[::1]:8080"),
            Some("file://"),
            Some("https://example.com"),
        ] {
            assert!(may_connect(origin, &allowed), "{origin:?}");
        }
        for origin in [
            "https://evil.example",
            "http://localhost.evil.example",
            "https://example.com.evil.example",
            "null",
        ] {
            assert!(!may_connect(Some(origin), &allowed), "{origin}");
        }
    }
}
