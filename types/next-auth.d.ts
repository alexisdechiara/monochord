import type { DefaultSession } from "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      /** The signed-in ListenBrainz (= MusicBrainz) username. */
      mbUsername?: string;
      /** True when the signed-in account is the instance's owner. */
      isOwner?: boolean;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    mbUsername?: string;
  }
}
