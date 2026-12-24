import { io } from "socket.io-client";

// One shared connection. It opens only after the user enters a name.
export const socket = io({ autoConnect: false });
