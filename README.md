# Mudra

A money book you talk to, in any of 11 languages spoken in India. Tell it what you spent, then ask before you buy.

**Try it: [mudra.krishnapaikine777.workers.dev](https://mudra.krishnapaikine777.workers.dev)**

You say *काल dinner चे 1200 दिले, अर्धे राहुलचे* and Mudra logs a ₹1,200 dinner for yesterday, with ₹600 owed by Rahul. You ask *3000 के shoes ले लूँ क्या?* and it answers aloud in Hindi, from your own money. The sums behind the answer appear next to it.

Then you keep talking. *नाही, 800 होते* corrects the dinner, and Rahul's half with it. *तो फिर कब लूँ?* gets you the month in which the shoes fit your savings goal.

Or take a photo of the bill and say who had what: *पनीर माझं, बिर्याणी राहुलची, बाकी आम्ही दोघांनी share केलं*. Everyone pays for what they had, with their part of the tax.

![After that sentence, a dinner bill of 1,281 rupees is in the book. The user's part is 798, Rahul owes 483, and each line of the bill shows who had it.](docs/who-had-what.png)

![Asked "When can I buy a phone for 20,000?", Mudra answers with two months, February 2027 if the savings goal waits and June 2027 if it doesn't, and shows the sums behind them.](docs/when-can-i-buy.png)

It opens on a made-up month so you can try it straight away. Press an example, type, or press the coin and speak.

## What it does

- Logs spending, income, loans and shared bills from one spoken sentence, even one that mixes languages.
- Corrects or removes any entry when you say so, even two at once: "the auto was 90 and the milk was 50". It remembers the last few sentences, so "no, it was 800" is enough. Everything can be undone.
- Asks when something is missing. "I got a haircut" gets you "How much was it?", never a guess.
- Reads a photo of a bill, in any of the 11 languages, and splits it by who had what. Tax, charges and discount follow what each one had. If a dish belongs to nobody yet, it asks who had it. "Rahul had 60%" and "the total was 1300, not 1281" work too. The entry keeps its bill, so "the biryani was Amit's" is still enough the next day, and so is "how much was the biryani?".
- Tells you if you can afford something, and if not, from which month: one month if you keep saving for your goal, and an earlier one if you pause it. It takes the money you have and your usual spending into account. It does the same for an EMI.
- Sets a goal when you say one: "save 50,000 by June for a trip" becomes ₹8,334 a month.
- Keeps track of who owes whom, and settles it in one press.
- Shows where the money went, against the same days of last month.

## How it works

1. **Saaras** (`saaras:v4`, codemix) turns the recording into text.
2. **Token Factory** (`deepseekv4.1-flash-1214`) labels the sentence: a payment, a correction, a goal or a question, and for a payment who, how much and which day. For a correction, a second call finds the entry in the whole book and says only what was wrong with it. If that model fails or has had too many calls this minute, `deepseekv4.1-flash-1017` takes over.
3. Plain code does every sum in paise. A language model never adds or divides anything.
4. For a question, code works out the facts and `gemma4` on Token Factory words the answer. If the answer has a number that isn't in the facts, Mudra throws it away and asks again. **Sarvam 105B** writes the answer when `gemma4` can't.
5. **Bulbul** (`bulbul:v4-flash`) says the answer in the language you asked in.
6. **Document AI** (Sarvam Vision) reads a bill: the shop, the day, each line and the total. It copies every number the way it is printed, like ೩೭೦ or ₹1,281.00, and code turns that into rupees, because a model that converts Kannada digits in its head gets some wrong. Code also checks that the lines and the tax give the total to the rupee. If they don't, or if Document AI is busy, `gemma4` reads the photo too, and when neither reading fits, the page says so. Then Token Factory labels who had which line, and code works out what each one pays.
7. When there are bills in the book, a first call decides what each part of the sentence is about. "Biryani 180" is a new payment, also with a bill on the screen that has a biryani. "The biryani was Amit's" is about that bill. "Auto 80, and the biryani was Amit's" is both.

Marathi, Hindi, English, Bengali, Gujarati, Kannada, Malayalam, Odia, Punjabi, Tamil and Telugu work. `server/evals/languages.ts` speaks seven sentences in each of them, four of them follow-ups, listens to them and checks the result.

Your book stays in your browser. The server keeps no recordings and no entries. It counts credits per visitor for two days, under a hash that changes daily. Sarvam keeps a photo of a bill for 45 days. The page takes the place and time out of the photo before sending it.

## Run it

You need Node 24 or later and a Sarvam API key from [Indus](https://indus.sarvam.ai).

```sh
cd server
npm install
echo 'SARVAM_API_KEY=your-key' > .dev.vars
npx wrangler dev --port 8799
```

Open http://localhost:8799. The microphone works on localhost and on https.

To put it online with your own Cloudflare account:

```sh
npx wrangler secret put SARVAM_API_KEY
npx wrangler deploy
```

`DAY_CREDITS` and `VISITOR_CREDITS` in `server/wrangler.jsonc` limit how many Sarvam credits the public link may use in a day.

### Tests

```sh
npm test                                          # money rules, balances, credit limit
npm run typecheck
SARVAM_API_KEY=your-key node evals/understand.ts  # 72 typed sentences
SARVAM_API_KEY=your-key node evals/talk.ts        # 121 corrections, goals and follow-ups
SARVAM_API_KEY=your-key node evals/bill.ts        # a photo of a bill, and 141 ways to say who had what
SARVAM_API_KEY=your-key node evals/about.ts       # 69 sentences: about a bill, or a new payment?
SARVAM_API_KEY=your-key node evals/languages.ts   # 11 languages, spoken
```

Put `BACKUP=1` in front to grade the backup model.

## What is where

| Folder | What |
|---|---|
| `server/` | Cloudflare Worker: listening, understanding, answers, credit limit |
| `web/` | The web page, in plain TypeScript and CSS |
| `ios/` | The iPhone app, in SwiftUI. Double tap the back of the phone and speak |
| `shared/` | Money cases that the server and the iPhone app are both tested against |

The typeface is [Anek](https://github.com/EkType/Anek) by Ek Type, under the SIL Open Font License.
