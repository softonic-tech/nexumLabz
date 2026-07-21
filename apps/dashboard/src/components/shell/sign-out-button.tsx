"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { useRouter } from "@/i18n/navigation";
import { postJson } from "@/lib/bff/client";

const responseSchema = z.object({ status: z.literal("signed-out") });

/**
 * Sign-out.
 *
 * A BUTTON POSTING JSON, not a link. A `<Link href="/api/auth/logout">` would
 * be a GET, and any page that could get a browser to load that URL — an
 * `<img>`, a prefetch, an overzealous link scanner — would sign the user out.
 * The BFF also requires the CSRF header, which `postJson` attaches and a plain
 * navigation cannot.
 *
 * Navigation proceeds even when the request fails: the BFF clears the cookie
 * unconditionally (see the route handler), so the local session is gone either
 * way and stranding the user on a page that no longer works would be worse than
 * a silent best-effort revocation.
 */
export function SignOutButton() {
  const t = useTranslations("common");
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleClick(): Promise<void> {
    setPending(true);
    await postJson("/api/auth/logout", { allDevices: false }, responseSchema);

    router.replace("/sign-in");
    // Discards the cached RSC payload rendered for the signed-in user. Without
    // it, a back-navigation can paint the previous customer's data from the
    // client router cache — on a shared machine that is a real disclosure.
    router.refresh();
  }

  return (
    <button
      className="btn btn--ghost btn--sm"
      type="button"
      onClick={() => void handleClick()}
      disabled={pending}
    >
      {pending ? t("signingOut") : t("signOut")}
    </button>
  );
}
