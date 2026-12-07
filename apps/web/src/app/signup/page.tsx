import type { Metadata } from "next";
import { OgletAuthPage } from "@/components/oglet/OgletAuthPage";

export const metadata: Metadata = {
  title: "Sign up",
  description: "Create your PayEven account.",
};

export default function SignUpPage() {
  return <OgletAuthPage mode="signup" />;
}
