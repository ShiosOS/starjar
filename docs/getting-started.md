# Get started with Starjar

In this tutorial, you create a household Jar with the **Roommates** preset, link a second device, and finish one task from start to reward.

![Animated walkthrough of first-run setup, pairing a second device, and adding another Jar](media/setup-and-pairing.webp)

[Watch the 720p setup walkthrough video](media/setup-and-pairing.webm)

## Before you start

You need one of the following:

- A deployed Starjar site from the [deployment guide](DEPLOY.md).
- A local dev server running on your computer. Run these commands in the repository folder to start one without a Cloudflare account:

```bash
pnpm install
cp .dev.vars.example .dev.vars
pnpm dev
```

Open `http://localhost:5173` in two browser tabs if you test locally. Use the top dev bar in the second tab to act as Member B.

## Step 1: Create your first Jar

A Jar holds one Earner's tasks, house rules, rewards, and point balance. Each Jar uses its own private encryption key on your device. Read [how Starjar works](how-starjar-works.md) for details.

1. Open Starjar on the Organizer's device.
2. Select **Roommates** under **Household preset**.
   The preset fills `Alex` and `Sam` as the default names, `Points` as **Points label**, and a house icon as **Emoji**. You can replace the names now or later in **Settings**.
3. Keep the first person selected under **Who starts as Organizer?**.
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

Now link the Earner's phone or browser tab so the Earner can view and complete tasks.

1. Open Starjar on the Earner's device.
   You see the **Join your household** screen.
2. If both devices are in the same room, select **Scan QR code** and scan the Organizer's screen.
3. If you are pairing by code, paste the backup code into **Backup code**.
4. Select **Join household**.

![Join your household screen with the backup code pasted in](screenshots/guide_03_join.png)

The Earner's device unlocks and opens **Tasks**. The balance card shows `Sam · Earner`, `0 Points`, and `Your balance`.

## Step 4: Add one task and one reward

Return to the Organizer's device to create a task and a reward.

1. Select **Tasks** in the top navigation bar.
2. Select **New task**.
3. Enter `Clean the stovetop` in **Task title**.
4. Enter `Wipe grates and backsplash after cooking` in **Details**.
5. Enter `10` in the points field.
6. Leave **One-off** selected and select **Create task**.
   The task appears in the Organizer's list and syncs to the Earner's device.
7. Select **Rewards** in the top navigation bar.
8. Select **New reward**.
9. Enter `Dinner takeout on me` in **Reward title**.
10. Enter `10` in the cost field and select **Add reward**.
11. Select **Pin goal** on the new reward card.

The balance card on both devices now shows a progress bar for `Dinner takeout on me`.

## Step 5: Complete the task and redeem the reward

Switch to the Earner's device to earn points and claim the reward.

1. On **Tasks**, select **Complete** on `Clean the stovetop`.
   The balance updates from `0 Points` to `10 Points`. The progress bar turns green and displays `100%`.
2. Select the green progress bar on the balance card.
   Starjar jumps to **Rewards**.
3. Select **Redeem 10** on `Dinner takeout on me`.
   The balance returns to `0 Points`, and the reward moves to the pending delivery list.
4. On the Organizer's device, open **Rewards** and select **Mark delivered** on the pending reward.
   The reward moves to completed history on both devices.

## Next steps

- Follow the [how-to guides](how-to.md) for recurring tasks, house rules, extra Jars, themes, and PIN locks.
- Check the [reference](reference.md) for every preset, role, schedule, and setting.
- Read [how Starjar works](how-starjar-works.md) to understand Jar isolation and browser encryption.
- Follow the [deployment guide](DEPLOY.md) to host Starjar on Cloudflare.
