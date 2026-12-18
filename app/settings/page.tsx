import type { Metadata } from "next";
import { SettingsDesk } from "@/components/SettingsDesk";

export const metadata: Metadata = {
  title: "Settings · Trackside",
  robots: { index: false },
};

export default function SettingsPage() {
  return <SettingsDesk />;
}
