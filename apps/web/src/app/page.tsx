import { PortalePayEven } from "@/components/portale/PortalePayEven";

export default function HomePage() {
  const demoUrl = process.env.NEXT_PUBLIC_DEMO_VIDEO_URL?.trim();
  return <PortalePayEven demoUrl={demoUrl?.startsWith("https://") ? demoUrl : undefined} />;
}
