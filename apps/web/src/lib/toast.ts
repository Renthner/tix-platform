import { toast as sonner, type ExternalToast } from 'sonner';

type Message = Parameters<typeof sonner.error>[0];

/**
 * Sonner with persistent error toasts: an error stays until the user closes it (close button on
 * every toast), so slow readers and magnifier users do not miss it. Other kinds keep the default
 * duration of the <Toaster>. Use only as a secondary channel next to an inline message.
 */
export const toast = Object.assign(
  (message: Message, data?: ExternalToast) => sonner(message, data),
  {
    ...sonner,
    error: (message: Message, data?: ExternalToast) =>
      sonner.error(message, { duration: Number.POSITIVE_INFINITY, ...data }),
  },
);
