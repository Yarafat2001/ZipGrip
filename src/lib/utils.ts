import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatMoney(amount: number, symbol = "৳"): string {
  return `${symbol}${Math.round(amount).toLocaleString("en-BD")}`;
}
