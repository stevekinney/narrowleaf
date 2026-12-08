import type { Config } from "@react-router/dev/config";

export default {
  appDirectory: "application",
  ssr: true,
  // originCheck is the only origin check: it is stricter and answers with the 403 page.
  allowedActionOrigins: ["**"],
} satisfies Config;
