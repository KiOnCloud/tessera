import { hashToken, randomToken } from "./secret-token";

export const createInviteToken = randomToken;
export const hashInviteToken = hashToken;
