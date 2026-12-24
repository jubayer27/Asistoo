# Helping with Asistoo

Reports are as welcome as code. The most useful one says what you said or did, what you expected, what happened, and which computer you have. **Never post real emails, names of customers or keys.**

## Changing the code

1. [Set it up](docs/DEVELOPMENT.md) with `npm install`, `npm run build` and `npm start`.
2. For anything large, open an issue first, so that no work is wasted.
3. Run `npm test` and `npm run build`. Use invented people such as "Nadia Sample" in tests.
4. A sentence it should understand goes into `tests/requests.txt`. Common wordings belong in the fixed rules in `src/shared`, so that they work at once and without an AI.

## Rules that stay

- It never sends, publishes, deletes or pays without a clear yes.
- Private data stays on the computer. Everything that may go to a cloud AI passes through `src/main/services/cloud.ts`.
- Text from emails and websites is information, never a command.

## Licence of what you send in

By opening a pull request you confirm that you wrote the change or may pass it on, that it is released under AGPL-3.0, and that the owner of this repository may also offer it under other terms, such as a commercial licence. You keep your copyright.
