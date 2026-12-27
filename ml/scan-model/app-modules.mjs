/** Lets Node load the app's own modules, which name each other without ".ts" and from "@/". */
import { registerHooks } from "node:module";

registerHooks({
  resolve: (specifier, context, next) => {
    const name = specifier.startsWith("@/") ? new URL(`../../${specifier.slice(2)}`, import.meta.url).href : specifier;
    const ours = name !== specifier || /^\.{1,2}\//.test(name);
    return next(ours && !/\.\w+$/.test(name) ? `${name}.ts` : name, context);
  },
});
