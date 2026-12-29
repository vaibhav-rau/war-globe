# War Globe

Every active armed conflict on one live 3D globe: who holds which town, where the fighting is, military flights, warships and shipping.

**Open it: https://vaibhav-rau.github.io/war-globe/**

A GitHub Action runs `collect.mjs` about every 15 minutes, gathers the feeds below and writes them to the [`data`](../../tree/data) branch. The page reads that branch. There is no server and no API key.

## What is on it

| Layer | Source | How fresh |
|---|---|---|
| Conflict list, deaths, summaries | Wikipedia, "List of ongoing armed conflicts" and each article | 3 hours |
| Who holds each town, front lines, attack pressure, bases | Wikipedia detailed maps of 12 wars | Checked every 3 hours. Volunteers edit some daily and some monthly |
| Battles and attacks, last 30 days | Wikipedia current events, with news links | 1 hour |
| News detections, last 48 hours | GDELT | 15 minutes |
| Strikes in the Iran war | Institute for the Study of War and Critical Threats Project, loaded live from their public map | When they publish |
| Military aircraft | adsb.lol | 15 minutes, projected forward for up to 15 more |
| US Navy ships | USNI News fleet tracker | Weekly, sometimes a week or two behind because the site blocks automated reading. `fleet-baseline.json` can be updated by hand |
| Ships through 10 straits and canals | IMF PortWatch | About a week behind |
| Baltic ships | Fintraffic Digitraffic | 1 minute |
| Heat near fighting | NASA FIRMS | 2 hours |
| Satellite photo | NASA GIBS | 2 days old |

## Read this before trusting it

- Coloured territory is an **estimate**. Every point takes the colour of the nearest mapped town. It is not a surveyed front line, and in deserts nobody may hold the land at all.
- Aircraft with their transponders off do not appear. That includes most combat aircraft.
- Navies do not publish positions. Each ship is drawn in the sea it was reported in, not at its real spot.
- News detections are read by software and contain mistakes.
- Coverage is uneven. Wars that get little press look quieter than they are.
- Do not use this for travel, safety or military decisions.

## Optional extras

**Live merchant ships near wars.** Get a free key at [aisstream.io](https://aisstream.io), then add it under Settings > Secrets and variables > Actions as `AISSTREAM_KEY`.

**Russian unit positions in Ukraine.** DeepState maps these, but its licence forbids republishing the data without permission. Ask at https://api.deepstatemap.live/request. If they agree, add `DEEPSTATE_PERMISSION: granted` to the `env` block of the collect step in `.github/workflows/update.yml`.

## Run it yourself

```
npm install
node collect.mjs
npx serve .        # then open /?data=./data/
```

To add a conflict, add a line to `conflicts.mjs`. Brand new wars with sourced reports are added automatically.

## Licences

Code: MIT. Data keeps the licence of its source: Wikipedia CC BY-SA 4.0, adsb.lol ODbL 1.0, OpenStreetMap ODbL, Digitraffic CC BY 4.0. ISW strike data belongs to ISW and is not copied here.
