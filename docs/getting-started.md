# Get started with Starjar

In this tutorial, you set up a household Jar for two roommates (**Alex** and **Sam**) with the **Roommates** preset, link a second device, and finish one task from start to reward.

Want to explore without installing anything? Try the [live interactive browser demo](https://shiosos.github.io/starjar/).

![Animated walkthrough of first-run setup, pairing a second device, and adding another Jar](media/setup-and-pairing.webp)

## Before you start

You need one of the following:

- A deployed Starjar site from the [deployment guide](DEPLOY.md).
- A local dev server running on your computer. Run these commands in the repository folder without a Cloudflare account:

```bash
pnpm install
pnpm dev
```

`pnpm dev` turns on local member switching automatically. Open `http://localhost:5173` in two browser tabs if you test locally, and use the top dev bar in the second tab to act as Member B.

## Step 1: Create your first Jar

A Jar holds one Earner's tasks, house rules, rewards, and point balance. Each Jar uses its own private encryption key on your device. Read [how Starjar works](how-starjar-works.md) for details.

1. Open Starjar on Alex's device.
2. Select **Roommates** under **Household preset**.
   The preset sets `Alex` and `Sam` as the names, `Organizer` and `Earner` as roles, `Points` as the currency label, and a house icon as the emoji. Select **Customize labels** if you want to edit role titles or the points label right away.
3. Keep `Alex` selected under **Who starts as Organizer?**.
4. Select **Start household**.

![First-run household setup form with the Roommates preset selected](screenshots/guide_01_setup.png)

You see the **Add another device** window with a QR code and a backup code.

## Step 2: Save the backup code

Starjar generates a 256-bit key in your browser and never sends it to the server. Save the backup code now so you can link other devices later.

1. Select **Copy backup code**.
   The button changes to **Backup code copied**.
2. Paste the backup code into a password manager.
3. Select the close button on **Add another device**.

![Add another device window displaying a QR code and a copyable backup code](screenshots/guide_02_pairing_qr.png)

You land on **Settings** with `Alex · Organizer` and `0 Points` under `Sam's balance`.

## Step 3: Link the second device

Now link Sam's phone or browser tab so Sam can view and complete tasks.

1. Open Starjar on Sam's device.
   You see the **Join your household** screen.
2. If Sam is next to Alex, select **Scan QR code** and scan Alex's screen.
3. If you are pairing by code, paste the backup code into **Backup code**.
4. Select **Join household**.

![Join your household screen with the backup code pasted in](screenshots/guide_03_join.png)

Sam's device unlocks and opens **Tasks**. The balance card shows `Sam · Earner`, `0 Points`, and `Your balance`.

## Step 4: Add one task and one reward

Return to Alex's device to create a task and a reward.

1. Select **Tasks** in the top navigation bar.
2. Select **New task**.
3. Enter `Clean the stovetop` in **Task title**.
4. Enter `Wipe grates and backsplash after cooking` in **Details**.
5. Enter `10` in the points field.
6. Leave **One-off** selected and select **Create task**.
   The task appears in Alex's list and syncs to Sam's device.
7. Select **Rewards** in the top navigation bar.
8. Select **New reward**.
9. Enter `Dinner takeout on me` in **Reward title**.
10. Enter `10` in the cost field and select **Add reward**.
11. Select **Pin goal** on the new reward card.

The balance card on both devices now shows a progress bar for `Dinner takeout on me`.

## Step 5: Complete the task and redeem the reward

Switch to Sam's device to earn points and claim the reward.

1. On **Tasks**, select **Complete** on `Clean the stovetop`.
   Sam's balance updates from `0 Points` to `10 Points`. The progress bar turns green and displays `100%`.
2. Select the green progress bar on the balance card.
   Starjar jumps to **Rewards**.
3. Select **Redeem 10** on `Dinner takeout on me`.
   Sam's balance returns to `0 Points`, and the reward moves to the pending delivery list.
4. On Alex's device, open **Rewards**, select **Deliver** on the pending reward, and confirm **Mark delivered**.
   The reward moves to completed history on both devices.

## Next steps

- Follow the [how-to guides](how-to.md) for recurring tasks, house rules, extra Jars, themes, and PIN locks.
- Check the [reference](reference.md) for every preset, role, schedule, and setting.
- Read [how Starjar works](how-starjar-works.md) to understand Jar isolation and browser encryption.
- Follow the [deployment guide](DEPLOY.md) to host Starjar on Cloudflare.
