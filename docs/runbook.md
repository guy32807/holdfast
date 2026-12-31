# Runbook

## Is it well?

| Where          | Says                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------- |
| `/api/healthz` | the process runs                                                                          |
| `/api/readyz`  | the database answers; how many messages are stuck, and how long the oldest one has waited |

Every log line is one JSON object with an `event`. An error that a person saw carries the same short `trace`.

| Event in the log           | Meaning                                              | What to do                                                                 |
| -------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------- |
| `delivery.retry`           | Salesforce or NetSuite didn't take a message         | nothing; it is tried again                                                 |
| `delivery.stuck`           | it gave up, or the message is wrong                  | read `reason`; when that is fixed, press Retry now under Connected systems |
| `pipeline.run` as an error | a check found wrong numbers, and nothing was sent on | see on Reports which check; compare `bookings` with `mart.bookings`        |
| `brief.fallback`           | the model failed, and the patterns took over         | nothing for one; for many, check the key and the model's status page       |
| `action.failed`            | a bug                                                | search for the `trace`                                                     |
| `not.ready`                | no database                                          | check `DATABASE_URL`, then the provider                                    |

## Settings

| Name                          | Needed        | Meaning                                                                                    |
| ----------------------------- | ------------- | ------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                | in production | PostgreSQL. Without it, a database inside the process that forgets everything at a restart |
| `DATABASE_URL_UNPOOLED`       | no            | a direct connection for migrations, if the first one goes through a pooler                 |
| `APP_SECRET`                  | in production | at least 32 characters; signs sessions, agent passes and webhooks                          |
| `CRON_SECRET`                 | for the clock | at least 16 characters                                                                     |
| `READER`, `ANTHROPIC_API_KEY` | no            | `READER=claude` and a key let Claude read enquiries                                        |

A new `APP_SECRET` signs everyone out and ends all agent passes. Set one at once if the old one may have leaked.

## Release

**Vercel:** `npx vercel deploy --prod`. The build applies new migrations first, so each must also suit the version that is
still running. To go back: `npx vercel rollback`. Migrations stay, which is why they only add.

**AWS** (never tried on a real account). Make the image repository, push the image, then apply the rest:

    terraform -chdir=infra apply -target=aws_ecr_repository.app
    docker build --platform linux/arm64 -t REPOSITORY:COMMIT .
    docker push REPOSITORY:COMMIT
    terraform -chdir=infra apply -var image_tag=COMMIT -var certificate_arn=ARN
