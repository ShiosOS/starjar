# How Starjar works

This page explains how Jars, roles, browser encryption, and offline sync fit together.

## One Jar per Earner

A Jar is an independent space with one Earner, one or more Organizers, one point balance, and one encryption key.

```mermaid
flowchart LR
  Jordan["Jordan (Organizer)"]
  Taylor["Taylor (Earner)"]
  Devon["Devon (Earner)"]

  JarA["Taylor's Jar\nOwn key, balance, tasks, rewards"]
  JarB["Devon's Jar\nOwn key, balance, tasks, rewards"]

  Jordan --> JarA
  Taylor --> JarA
  Jordan --> JarB
  Devon --> JarB
```

Separating Jars keeps each person's tasks, house rules, and notes private from everyone else in the household. Taylor cannot read or open Devon's Jar because Taylor's device does not hold Devon's key.

## Why roles are flexible

Starjar uses two generic roles inside every Jar: **Organizer** and **Earner**.

- Roommates or partners can keep the default labels (`Organizer` and `Earner`) and swap roles whenever they trade responsibilities.
- Parents can pick the **Parent & Kid** preset to rename the labels to `Parent` and `Kid` with `Stars`.
- Any Jar can rename both people, both role titles, and the points label at any time in **Settings**.

Because role labels are plain display settings, the same workflow fits roommates splitting chores, partners tracking favors, or families running allowances.

## Why you pair devices with a QR or backup code

Starjar runs on Cloudflare Workers and Durable Objects, yet Cloudflare cannot read your task names, notes, rules, rewards, or display names.

```mermaid
flowchart LR
  DevA["Jordan's device\nEncrypts with Jar key"]
  Server["Cloudflare Worker and SQLite\nStores ciphertext and point math"]
  DevB["Taylor's device\nDecrypts with Jar key"]

  DevA -->|AES-256-GCM ciphertext| Server
  Server -->|AES-256-GCM ciphertext| DevB
```

1. When you create a Jar, your browser generates a random 256-bit AES-GCM key and stores it in local IndexedDB.
2. Your browser never sends that key to Cloudflare.
3. To unlock the Jar on a second device, you transfer the key directly by scanning the QR code or pasting the backup code.
4. The server checks point math, balances, stock limits, and permissions while keeping all text encrypted.

This design removes the need to trust the server operator with private household text. The trade-off is that no administrator can recover a lost Jar key. Save every Jar's backup code in a password manager as soon as you create it.

## How offline edits sync

Starjar stores an encrypted snapshot of each Jar in browser IndexedDB. When your phone loses signal:

1. You can still browse your tasks, rules, rewards, and history.
2. Any task completion, bonus, or edit enters an encrypted local queue in IndexedDB.
3. When your connection returns, Starjar replays the queued edits to the server in order and pushes updates to other linked devices over WebSocket.

## Further reading

- Read [SECURITY.md](../SECURITY.md) for the threat model, cryptographic details, and known limits.
- Read [GLOSSARY.md](../GLOSSARY.md) for exact domain terms used in the codebase.
- Browse [docs/adr/](adr/) for architecture decision records.
