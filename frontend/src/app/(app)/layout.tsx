import { Nav } from "@/components/nav";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <Nav />
      {/* One column shared with the top bar; cards 12px apart across and down. */}
      <main className="column flex flex-1 flex-col gap-3 pt-6 pb-20">{children}</main>
    </>
  );
}
