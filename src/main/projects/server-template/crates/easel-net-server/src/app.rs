use crate::companion::{self, CompanionOptions};
use crate::config::Config;
use crate::server::{Behaviour, Code, Game, Server};
use easel_net::websocket::WebSocketServer;
use easel_net::{Result, ServerTransport};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Arc;

const HELP: &str = "\
Runs the game for many players.

  (nothing)              Run a server until it is stopped
  companion              Wait in the background for games on this computer that want to host

Options:
  --config <file>        The settings. Default: server.json here or next to this program
  --public <folder>      The folder with scenes and prefabs
  --scene <path>         The scene, below that folder
  --max-players <count>
  --listen <address>     Such as 0.0.0.0:7777

Options of companion:
  --port <port>          Default: 7770
  --allow-origin <url>   Let the page at this address host too, such as https://example.com
  --exit-with-parent     End when the program that started this one ends";

/// The program of a server: the code of the game, and the command line.
#[derive(Clone)]
pub struct App {
    code: Code,
}

#[derive(Debug, Default, PartialEq)]
struct Arguments {
    is_companion: bool,
    is_help: bool,
    config: Option<PathBuf>,
    public: Option<PathBuf>,
    scene: Option<String>,
    max_players: Option<usize>,
    listen: Option<String>,
    companion: CompanionOptions,
}

impl App {
    /// * `make` - Makes the [`Game`]. Every server gets a new one.
    pub fn new<G: Game + 'static>(make: impl Fn() -> G + Send + Sync + 'static) -> Self {
        let make = move || -> Box<dyn Game> { Box::new(make()) };
        Self {
            code: Code {
                game: Arc::new(make),
                behaviours: HashMap::new(),
            },
        }
    }

    /// Adds the code of objects whose Network Object has this behaviour. Each gets its own.
    pub fn behaviour<B: Behaviour + 'static>(
        mut self,
        name: &str,
        make: impl Fn() -> B + Send + Sync + 'static,
    ) -> Self {
        let make = move || -> Box<dyn Behaviour> { Box::new(make()) };
        self.code
            .behaviours
            .insert(name.to_string(), Arc::new(make));
        self
    }

    /// Makes a server without the command line, for tests or another program.
    pub fn server(
        &self,
        config: &Config,
        transports: Vec<Box<dyn ServerTransport>>,
    ) -> Result<Server> {
        Server::new(config, &self.code, transports)
    }

    /// Does what the command line says. Return it from `main`.
    pub fn run(self) -> ExitCode {
        match self.start(std::env::args().skip(1)) {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => {
                eprintln!("{error}");
                ExitCode::FAILURE
            }
        }
    }

    fn start(self, arguments: impl Iterator<Item = String>) -> Result<()> {
        let arguments = parse(arguments)?;
        if arguments.is_help {
            println!("{HELP}");
            return Ok(());
        }
        let config = load_config(&arguments)?;
        if arguments.is_companion {
            return companion::run(self, config, arguments.companion);
        }
        let transport = WebSocketServer::bind(&config.listen)?;
        let port = transport.port();
        let mut server = self.server(&config, vec![Box::new(transport)])?;
        println!("{} is open on port {port}", config.scene);
        for address in server.addresses() {
            println!("Players can connect to {address}");
        }
        server.run(|| true);
        Ok(())
    }
}

fn parse(mut arguments: impl Iterator<Item = String>) -> Result<Arguments> {
    let mut parsed = Arguments::default();
    while let Some(argument) = arguments.next() {
        let mut value = || {
            arguments
                .next()
                .ok_or_else(|| format!("{argument} needs a value"))
        };
        match argument.as_str() {
            "companion" => parsed.is_companion = true,
            "--help" | "-h" => parsed.is_help = true,
            "--config" => parsed.config = Some(value()?.into()),
            "--public" => parsed.public = Some(value()?.into()),
            "--scene" => parsed.scene = Some(value()?),
            "--max-players" => parsed.max_players = Some(number(&argument, &value()?)?),
            "--listen" => parsed.listen = Some(value()?),
            "--port" => parsed.companion.port = number(&argument, &value()?)?,
            "--allow-origin" => parsed.companion.origins.push(value()?),
            "--exit-with-parent" => parsed.companion.is_child = true,
            _ => return Err(format!("Unknown option {argument}. Try --help.").into()),
        }
    }
    Ok(parsed)
}

fn number<T: std::str::FromStr>(name: &str, value: &str) -> Result<T> {
    value
        .parse()
        .map_err(|_| format!("{name} cannot be {value}").into())
}

fn load_config(arguments: &Arguments) -> Result<Config> {
    let mut config = match arguments.config.clone().or_else(find_config) {
        Some(path) => Config::load(&path)?,
        None if arguments.public.is_some() => Config::default(),
        None => return Err("There is no server.json here. Say where with --config.".into()),
    };
    if let Some(public) = &arguments.public {
        config.public = public.clone();
    }
    if let Some(scene) = &arguments.scene {
        config.scene = scene.clone();
    }
    if let Some(count) = arguments.max_players {
        config.max_players = count;
    }
    if let Some(listen) = &arguments.listen {
        config.listen = listen.clone();
    }
    Ok(config)
}

fn find_config() -> Option<PathBuf> {
    let here = PathBuf::from("server.json");
    let program = std::env::current_exe().ok()?;
    let next_to_it = program.parent().map(|folder| folder.join("server.json"));
    [Some(here), next_to_it]
        .into_iter()
        .flatten()
        .find(|path: &PathBuf| Path::is_file(path))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_all(arguments: &[&str]) -> Result<Arguments> {
        parse(arguments.iter().map(|a| a.to_string()))
    }

    #[test]
    fn reads_the_command_line() {
        let parsed = parse_all(&["--scene", "scenes/Arena.scene.json", "--max-players", "4"]);
        let parsed = parsed.unwrap();
        assert_eq!(parsed.scene.as_deref(), Some("scenes/Arena.scene.json"));
        assert_eq!(parsed.max_players, Some(4));
        assert!(!parsed.is_companion);

        let parsed = parse_all(&["companion", "--port", "7000", "--exit-with-parent"]).unwrap();
        assert!(parsed.is_companion && parsed.companion.is_child);
        assert_eq!(parsed.companion.port, 7000);

        assert!(parse_all(&["--port"]).is_err());
        assert!(parse_all(&["--max-players", "many"]).is_err());
        assert!(parse_all(&["--what"]).is_err());
    }
}
