import type { Metadata } from "next";
import { OgletAuthPage } from "@/components/oglet/OgletAuthPage";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your PayEven account.",
};

export default function LoginPage() {
  return <OgletAuthPage mode="login" />;
}
