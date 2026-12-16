# Splotch

[![CI](https://github.com/GabrielHub/splotch/actions/workflows/ci.yml/badge.svg)](https://github.com/GabrielHub/splotch/actions/workflows/ci.yml)

**[Play Splotch in your browser](https://splotch-production.up.railway.app)** · [Controls and tactics](docs/PLAYING.md) · [Couch setup](docs/PLAYING.md#couch-play)

Splotch is a 3D elemental arena brawler set in a living ink illustration. Start with a monochrome citadel. Soak the stone, send lightning through the puddles and knock a rival through a lock to raise a new district. By the end of the fight, you can read the match in the paint.

![A fighter charging Meteor over a court splashed with turquoise and violet paint](docs/images/charged.jpg)

## First match

Choose **Play → Tutorial** to learn the elements in _First Whiteout_. Try hitting a wet target with Fire for a burst of Steam, then try Spark on the next one.

Survive **Horde** together or fight for knockouts in **Versus**. Play solo, share a couch with up to four players, or invite friends to a private online room. Use a WebGL 2 browser with a keyboard and mouse, controller or touch screen.

## Run locally

Use Node 24 and [Vite+](https://viteplus.dev/guide/). The fighter model is bundled. No account, keys or database required.

```sh
vp install --frozen-lockfile
vp run dev
```

Open [localhost on port 5173](http://localhost:5173). The dev command starts the game server alongside Vite so rooms and local controller support work.

## Explore the project

- [Vision](docs/VISION.md) and [game design](docs/GAME_DESIGN.md) explain what a fight should feel like.
- [Art direction](docs/ART_DIRECTION.md) shows how ink and paint meet inked fire and photorealistic light and water.
- [Roadmap](docs/ROADMAP.md) outlines creative priorities and open questions.
- [Architecture](docs/ARCHITECTURE.md) maps the code. [Contributing](CONTRIBUTING.md) covers setup, checks, Blender exports and [manual deployment](CONTRIBUTING.md#deployment).
- [Report security issues privately](SECURITY.md).

[MIT license](LICENSE) · [Third-party notices](public/licenses)
