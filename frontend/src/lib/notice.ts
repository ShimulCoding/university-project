type Notice = { id: number; message: string } | null;

let current: Notice = null;
const listeners = new Set<() => void>();
const publish = (next: Notice) => {
  current = next;
  listeners.forEach((listener) => listener());
};

/** Shows a short message at the bottom of whatever page is open. */
export function announce(message: string) {
  const notice = { id: (current?.id ?? 0) + 1, message };
  publish(notice);
  setTimeout(() => {
    if (current === notice) publish(null);
  }, 7000);
}

export const noticeStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  read: () => current,
};
