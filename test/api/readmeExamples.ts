import { readFileSync } from "fs";
import { resolve } from "path";

/** The ```ts examples of the README's "Use as a library" section, in order. */
const readme = readFileSync(resolve("README.md"), "utf-8");
const section = readme.slice(readme.indexOf("## Use as a library"), readme.indexOf("## Developing"));
export const readmeExamples = [...section.matchAll(/```ts\n([\s\S]*?)```/g)].map((match) => match[1]);
