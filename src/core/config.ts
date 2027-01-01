import type defaults from "../../config/default.json";
export type Config = Omit<typeof defaults, "messages" | "clock" | "flowers"> & {
  messages: { text: string; cleanText?: string; emotion: string; flower: number; start: number; typed: number; del: number; end: number; pauseBefore?: string; typo?: { at: number; wrong: string } }[];
  clock: (number | string)[][];
  flowers: FlowerConfig[];
};
export interface FlowerConfig {
  emotion: string; center: number[]; radius: number; layers: number[]; width: number; point: number; cup: number; openness: number;
  face: number[]; color: string; bloom: number[]; stemBend: number; density: number;
}
export interface Emotion { velocity: number; spin: number; restitution: number; friction: number; roughness: number; emissive: number; drift: number; }
export const emotionOf = (c: Config, name: string): Emotion => (c.emotions as Record<string, Emotion>)[name] ?? (c.emotions as Record<string, Emotion>).longing;
