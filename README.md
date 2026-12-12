# Speech Surveys

Mobile-first feedback forms, one QR code per survey, an in-browser question editor and a results dashboard.
Participants can give a name or stay anonymous.

```bash
npm install
ADMIN_KEY=your-long-secret BASE_URL=https://survey.yoursite.com DATA_DIR=/var/lib/survey node server.js
```

The server refuses to start in production (when `BASE_URL` is set) if `ADMIN_KEY` is `changeme` or shorter than 6 characters.

## Admin (log in with your admin key at `/admin`)

- Create a survey (blank, or a copy of an existing one) and edit its title, intro, thank-you message and questions.
- Question types: typed answer, choose-several (tick all that apply), choose-one (choose-one and choose-several questions can have an optional follow-up question, shown for chosen answers; the follow-up can be a typed answer, choose-one or choose-several), rating 1-5.
- Colours: pick a preset (Toastmasters, Ocean, Forest, Plum, Midnight) or set the page background, cards, text, buttons and title colours individually, with a live preview and readability warnings. Each survey keeps its own colours.
- Results can be viewed **by submission** or **by question** (tallies for choice/rating questions, all typed answers grouped under each question). The switch remembers your last choice.
- Delete a single submission, or clear all responses for a survey (e.g. test data), from the results page. Deletion is permanent.
- Results, CSV download and printable QR code for each survey.
- Deleting a survey archives it (and its responses) in `DATA_DIR/deleted/`.
- Editing keeps existing answers. Deleted questions stay in the results and CSV marked "(removed)".
- Wrong-key attempts are limited to 10 per 15 minutes per address.

## One-click answers by email

For a quick poll inside an email (for example the Christmas party thank-you and debrief invite), open a survey's **Email one-click answers** page in the admin:

1. Write the subject, message and sign-off. Every choose-one question of the survey becomes a row of buttons in the email.
2. Paste the people, one per line: `Name, email`. Each person gets a private link. People who stay on the list keep their link.
3. Send from your own Gmail, either:
   - one at a time: **Copy email & open Gmail** copies that person's email and opens a Gmail message with the address and subject filled in. Paste into the body; or
   - all at once: open the generated Google Apps Script, paste it into a new project at script.google.com, run `sendTestToMe`, then `sendAll`.

If the survey's first choose-one question lists `skipRestWhen` answers in its JSON (the debrief survey uses `"skipRestWhen": ["Sorry, not this time"]`), the email shows only that first question. Its page asks the remaining questions, unless one of those answers was picked, in which case it just says thank you.

A click on a button opens a small "Thanks, got it!" page that saves the answer and shows the other questions, so people can answer the rest there too. A later click replaces their answer. The answer is saved by the page's script, not the link itself, so mail security scanners that open links don't vote for people. Answers appear on the normal results page and CSV, one row per person, under their name.

`BASE_URL` must be set, because the email's links are built from it.

The ready-made debrief survey is in `seed-surveys/christmas-debrief.json`. On a server that already has surveys, copy it in once:

```bash
cp seed-surveys/christmas-debrief.json "$DATA_DIR/surveys/"
```

## Public URLs

| URL | What |
| --- | --- |
| `/s/<slug>` | A survey (e.g. `/s/speech`) |
| `/qr/<slug>.svg` | Printable QR code |
| `/r/<slug>/<token>` | A person's one-click answer page (the email buttons link here) |

## Data

Everything lives in `DATA_DIR` (default `./data`): `surveys/*.json` (questions), `<slug>.jsonl` (responses), `invites/<slug>.json` (email text, people and their private links), `deleted/`.
The first run seeds `surveys/` from `seed-surveys/`. Back up the whole `DATA_DIR` folder.
Updating the code (`git pull`) never touches your surveys or responses.
