import { handle } from "../lib/hub.js";
export const GET = (req: Request) => handle(req);
export const POST = (req: Request) => handle(req);
export const DELETE = (req: Request) => handle(req);
export const config = { maxDuration: 60 };
