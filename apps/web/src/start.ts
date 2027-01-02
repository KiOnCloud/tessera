import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { answeringInput } from "~/server/guard";

const sameOrigin = createCsrfMiddleware({
  filter: ({ handlerType }) => handlerType === "serverFn",
});

const inputRefusals = createMiddleware({ type: "function" }).server(({ next }) =>
  answeringInput(async () => next()),
);

export const startInstance = createStart(() => ({
  requestMiddleware: [sameOrigin],
  functionMiddleware: [inputRefusals],
}));
