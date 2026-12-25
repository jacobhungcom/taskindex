# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue. Use GitHub's private reporting: open the repository's **Security** tab and choose **Report a vulnerability**.

Include what you can:

- what an attacker could do, and what they need first (an account, a token, network access);
- steps or a request that shows it, against your own local or test deployment;
- the commit you tested.

This is a one-person project, so replies are best effort. You will get an answer before anything is published, and credit in the fix if you want it.

Please do not test against deployments you do not own. Every TaskIndex installation belongs to the person who deployed it.

## What happens after you report

1. I confirm the problem on a local deployment and judge how serious it is. Nothing is published yet.
2. I fix it privately, test it, and update my own deployment.
3. I publish the fix on `main` with a GitHub Security Advisory that says what is affected and how to update. Self-hosted installations are safe once they update.
4. With your permission, the advisory credits you.

## Supported versions

Only the latest commit on `main` gets fixes. Self-hosted installations get them by updating (see [Updating to a new version](README.en.md#updating-to-a-new-version)).

## Keeping your own deployment safe

- Keep `ADMIN_TOKEN` secret and random (`node -p "require('crypto').randomBytes(32).toString('hex')"`). Anyone with it can create and revoke tokens and reset your password. If it leaks, replace it with `npx wrangler secret put ADMIN_TOKEN`.
- Use a long random `SETUP_CODE` and create your account right after deploying.
- Do not set `WEB_PASSWORD` on a new installation.
- Give each AI client its own token, and revoke it in Settings when you stop using it.
- Turn on authenticator codes or a passkey in Settings.
- On the Workers Paid plan, set a spending limit and a budget alert (see "Keeping costs under control" in the [README](README.en.md)).
- Update from time to time: `git pull`, `npm ci`, `npx wrangler deploy`.

How sign-in, tokens and data are protected is described in [docs/security.md](docs/security.md).
