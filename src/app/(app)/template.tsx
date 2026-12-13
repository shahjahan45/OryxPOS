/** Re-mounts on every navigation inside the app, giving each page a short, subtle entrance. */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-page-in">{children}</div>;
}
