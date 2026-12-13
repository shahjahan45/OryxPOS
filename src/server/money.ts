import { toMajor, toMinor } from "@/lib/domain/cart";
export const m = (major: number | string | null | undefined, d: number) => toMinor(Number(major ?? 0), d);
export const M = (minor: number, d: number) => toMajor(minor, d);
