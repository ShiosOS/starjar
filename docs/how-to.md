# How to use Starjar

Use these guides to run daily tasks, house rules, rewards, multiple Jars, themes, and device locks. The examples use the **Roommates** preset with **Alex** (Organizer) and **Sam** (Earner).

![Animated walkthrough of awarding points, checking history, viewing rules and rewards, switching Jars, changing themes, and previewing the Earner view](media/daily-flow.webp)

[Try these flows in the live interactive demo](https://shiosos.github.io/starjar/)

## Create a task

Organizers add tasks that award points when finished.

1. Open **Tasks** and select **New task**.
2. Enter a **Task title** and optional **Details**.
3. Enter a point value or pick a quick preset (`5`, `10`, `15`, `25`, or `50`).
4. Pick a schedule: **One-off**, **Daily**, **Weekdays**, **Weekly**, or **Interval**.
5. If you want to review the work before points count, turn on **Requires Organizer approval**.
6. Select **Create task**.

## Complete and approve a task

Earners mark tasks finished in one tap from **Tasks**.

![Earner view showing Your balance and one-tap Complete buttons on open tasks](screenshots/guide_04_earner_view.png)

### When a task does not require approval

1. Open **Tasks** on the Earner's device.
2. Select **Complete** on the task card.

Starjar adds the points immediately and logs the completion in **History**.

### When a task requires approval

1. On the Earner's device, select **Submit** on the task card (or use the note button to attach an optional check-in note).
2. On the Organizer's device, open **Tasks**.
3. Select **Approve** to award the points, or select **Send back** to return the task to the open list.

## Award a bonus or deduct points

Organizers can adjust points outside of scheduled tasks.

1. Select **Bonus** or **Deduct** on the balance card.
2. Select a saved quick note at the top, or type an **Amount** and a **Note**.
3. Select the submit button to save the entry.

If you make a mistake, select **Undo** on the bottom toast, or open **History** and select **Reverse** on any entry. Starjar records a compensating entry rather than erasing the log.

## Add a house rule and log a bonus or slip

House rules keep shared agreements visible and attach one-tap bonus and deduction buttons.

![Rules tab showing house rules with Bonus and Slip buttons](screenshots/guide_05_rules.png)

1. Open **Rules** and select **New rule**.
2. Enter a **Rule** title and optional **Details**.
3. Enter default point values for **Bonus** and **Slip**.
4. Select **Add rule**.
5. To log an event later, select **Bonus** or **Slip** on the rule card.

## Add a reward, pin a goal, and redeem it

Organizers create rewards. Either member can pin one goal to the balance card.

1. Open **Rewards** and select **New reward**.
2. Enter a **Reward title**, optional **Details**, and a point cost.
3. Optional: set a **Stock limit** or **Cooldown hours**.
4. Select **Add reward**.
5. Select **Pin goal** on the reward you want to track on the balance card.
6. When the balance reaches the cost, the Earner selects **Redeem** on the reward card.
7. The Organizer selects **Deliver** and confirms **Mark delivered** after fulfilling the reward, or selects **Refund** to return the points.

## Add a second Jar for another person

Each Earner gets an isolated Jar with its own balance, tasks, and encryption key.

1. Select the Jar switcher pill in the top right corner.
2. Select **New Jar**.
3. Choose **Existing person** or select **Invite by email** and enter their email address.
4. Optional: select **Co-Organizers** who should also manage this Jar.
5. Pick a **Household preset** and edit the names, role labels, and currency.
6. Optional: under **Copy from existing Jar**, choose an existing Jar to copy its tasks, rules, or rewards.
7. Select **Create Jar**.
8. Share the QR code or backup code with the new Earner, then select **Done**.

## Preview the Earner view or swap roles

Organizers can check what the Earner sees without switching devices.

1. Select the gear button in the top right corner to open **Settings**.
2. Under the Jar section, select **View as Earner** (the label matches your Jar's earner title).
3. Browse **Tasks**, **Rules**, **Rewards**, and **History** in read-only mode.
4. Select **Exit** in the top banner to return to the Organizer view.

To trade who manages a two-person Jar, open **Settings**, select **Swap roles**, and confirm.

## Change the theme or create a custom theme

Theme preferences stay on the current device unless you publish a custom theme to the Jar.

![Settings screen grouped by Jar, device appearance and controls, and household data](screenshots/guide_06_settings.png)

1. Open **Settings**.
2. Under **This device**, pick **Minimal**, **Warm**, or **Lottie**.
3. Pick **Light** or **Dark**.
4. To build your own palette, select **New theme**, choose colors and typography, and save it locally or share it with the Jar.

## Turn on notifications or a PIN lock

Both controls live under **This device** in **Settings** and apply only to the current browser or Home Screen app.

### Notifications

1. On iPhone or iPad, add Starjar to your Home Screen first.
2. Open **Settings** and select **Notifications**.
3. Turn on push notifications and allow browser permission when prompted.
4. Select **Alert types and test** to choose which events trigger alerts or send a test alert, or configure **Quiet hours**, muted Jars, and **Discreet lock screen**.

### Privacy lock

1. Open **Settings** and select **Privacy lock**.
2. Enter a PIN to lock Starjar on this device.
3. Optional: turn on background blur to hide the screen in the app switcher.

## Export a backup or link a replacement device

### Export a local JSON backup

1. Open **Settings**.
2. Under **Household and data** (or **Data**), select **Export backup**.

Starjar downloads a decrypted JSON file of the current Jar directly from your browser.

### Link a replacement device

1. On an already linked device, open **Settings** and select **Add another device**.
2. On the new device, sign in and scan the QR code or paste the backup code.
3. If you lost all linked devices, sign in on the new device and paste the backup code you saved during setup.
