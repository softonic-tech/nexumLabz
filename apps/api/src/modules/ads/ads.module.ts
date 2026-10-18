import { Module } from "@nestjs/common";

import { ADS_FETCH, AdConversionsOutboxHandler } from "./ad-conversions.outbox-handler";

/**
 * Server-side ad conversion reporting (Meta Conversions API, TikTok Events
 * API). Its one consumer is the `ads.conversion` outbox handler, registered
 * with the outbox like every other topic.
 */
@Module({
  providers: [
    AdConversionsOutboxHandler,
    { provide: ADS_FETCH, useValue: ((input, init) => fetch(input, init)) satisfies typeof fetch },
  ],
  exports: [AdConversionsOutboxHandler],
})
export class AdsModule {}
