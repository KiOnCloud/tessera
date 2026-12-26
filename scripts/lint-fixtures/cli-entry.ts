import { argv } from "node:process";

export const key = process.env.TESSERA_API_KEY;
export const report = () => console.log(argv.length);
