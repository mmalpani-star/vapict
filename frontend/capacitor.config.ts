import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.vapict.app",
  appName: "Vapict",
  webDir: "out",
  backgroundColor: "#0a0a0b",
  plugins: {
    LocalNotifications: {
      iconColor: "#FF4D2D",
    },
  },
};

export default config;
