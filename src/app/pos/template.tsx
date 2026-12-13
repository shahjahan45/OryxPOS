/** A short fade between the POS home and the tills (no movement, so nothing jumps under the cashier's hands). */
export default function PosTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-fade-in">{children}</div>;
}
