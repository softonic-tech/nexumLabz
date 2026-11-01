/** Telegram's paper-plane mark. Decorative: the link or label beside it names the destination. */
export function IconTelegram({ className }: { readonly className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M21.2 3.8 2.9 10.9c-1.1.4-1.1 1.1-.2 1.4l4.7 1.5 1.8 5.6c.2.6.4.8.8.8.4 0 .6-.2.8-.5l2-2 4.1 3c.8.4 1.3.2 1.5-.7l2.7-13c.3-1.2-.4-1.7-1.1-1.2Z"
        fill="currentColor"
      />
    </svg>
  );
}
