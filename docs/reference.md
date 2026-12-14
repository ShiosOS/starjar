# Reference

Use this page to look up Starjar presets, roles, tabs, schedules, settings, local development, and encryption boundaries.

Try the interactive browser sandbox at [shiosos.github.io/starjar](https://shiosos.github.io/starjar/), or run `pnpm install` then `pnpm dev` locally to test Organizer and Earner views side by side without `.dev.vars`.

## Household presets

Presets fill the name, role, and currency fields during setup or Jar creation. During first-run setup, select **Customize labels** to expand the role titles and points label, or edit them anytime in **Settings**.

| Preset           | First name | Second name | Organizer title | Earner title | Points label | Emoji    |
| :--------------- | :--------- | :---------- | :-------------- | :----------- | :----------- | :------- |
| **Parent & Kid** | `Parent`   | `Kid`       | `Parent`        | `Kid`        | `Stars`      | ⭐       |
| **Partners**     | `Alex`     | `Sam`       | `Organizer`     | `Earner`     | `Points`     | ✨       |
| **Roommates**    | `Alex`     | `Sam`       | `Organizer`     | `Earner`     | `Points`     | 🏡       |
| **Custom**       | Editable   | Editable    | Editable        | Editable     | Editable     | Editable |

## Roles and permissions

Every Starjar instance has one or more **Admins** and one or more **Jars**. Each Jar assigns a role to each member.

| Role             | Scope          | Permissions                                                                                                       |
| :--------------- | :------------- | :---------------------------------------------------------------------------------------------------------------- |
| **Admin**        | Whole instance | Invite new people by email, revoke member access, and view all household members.                                 |
| **Jar Owner**    | One Jar        | All Organizer actions, plus add or remove Co-Organizers, archive the Jar, or delete the Jar.                      |
| **Co-Organizer** | One Jar        | Create and edit tasks, rules, and rewards; approve tasks; award bonuses or deductions; deliver or refund rewards. |
| **Earner**       | One Jar        | Complete or submit tasks, pin a goal, redeem rewards, add emoji reactions, and view history.                      |

## Navigation tabs

| Tab         | Contents                                                                                                      |
| :---------- | :------------------------------------------------------------------------------------------------------------ |
| **Tasks**   | Open tasks, pending approvals, and tasks completed in the current cycle.                                      |
| **Rules**   | House rules with quick **Bonus** and **Slip** actions.                                                        |
| **Rewards** | Available rewards, goal pinning, redemption button, and pending delivery or refund queue.                     |
| **History** | Seven-day summary card, append-only ledger entries, emoji reactions, and **Reverse** controls for Organizers. |

## Task schedules

| Schedule     | Behavior                                                     |
| :----------- | :----------------------------------------------------------- |
| **One-off**  | Runs once and moves to completed history after completion.   |
| **Daily**    | Resets once per calendar day. Tracks a daily streak.         |
| **Weekdays** | Resets on the selected days of the week (`Su` through `Sa`). |
| **Weekly**   | Resets once per week on the selected day.                    |
| **Interval** | Resets every `N` days after the previous completion.         |

Turn on **Pause streaks** in **Settings** during travel or illness so missed cycles do not break active streaks.

## Settings map

Select the gear button in the top right corner to open **Settings**. Rows are grouped by what they affect.

### `<Name>'s Jar`

Settings in this section affect the currently open Jar for all of its members.

| Row                            | Who sees it | Action                                                                                                |
| :----------------------------- | :---------- | :---------------------------------------------------------------------------------------------------- |
| **Roles**                      | All members | Shows current roles. Organizers can select **View as Earner** or **Swap roles** (in two-person Jars). |
| **Pause streaks**              | Organizers  | Pauses or resumes streak tracking for recurring tasks.                                                |
| **Names, roles, and currency** | Organizers  | Edits member display names, role titles, currency name, and emoji.                                    |
| **People in this Jar**         | Jar Owner   | Adds or removes Co-Organizers, archives the Jar, or deletes the Jar.                                  |
| **Add another device**         | All members | Displays this Jar's pairing QR code and backup code.                                                  |

### `This device`

Settings in this section stay on the current browser or installed Home Screen app.

| Row               | Action                                                                                               |
| :---------------- | :--------------------------------------------------------------------------------------------------- |
| **Appearance**    | Switches between **Minimal**, **Warm**, **Lottie**, and custom themes in **Light** or **Dark** mode. |
| **Notifications** | Configures encrypted Web Push alerts, quiet hours, per-Jar mute, and discreet lock screen mode.      |
| **Privacy lock**  | Enables a local PIN lock and background app-switcher blur.                                           |

### `Household and data`

Non-admin members see this section labeled **Data**.

| Row                      | Who sees it | Action                                                                    |
| :----------------------- | :---------- | :------------------------------------------------------------------------ |
| **All household people** | Admins      | Invites new household emails or revokes access across the whole instance. |
| **Export backup**        | All members | Downloads a decrypted JSON backup of the current Jar.                     |
| **Troubleshooting**      | All members | Shows local sync, cache, and service worker status.                       |

## Encryption boundaries

The browser encrypts user content with AES-256-GCM before every upload. Read [SECURITY.md](../SECURITY.md) for the complete threat model.

| Stored as ciphertext on Cloudflare                     | Stored as structural metadata on Cloudflare             |
| :----------------------------------------------------- | :------------------------------------------------------ |
| Task titles, descriptions, and completion notes        | Jar IDs, member emails, and Jar roles                   |
| House rule titles, details, and slip notes             | Point balances, task point values, and reward costs     |
| Reward titles, descriptions, and delivery notes        | Recurrence schedules, timestamps, and completion counts |
| Member display names, role titles, and currency labels | Key fingerprint (SHA-256) used to verify backup codes   |
| Custom shared themes and push notification payloads    | Web Push subscription endpoints                         |
