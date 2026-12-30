# Real-time chat with an AI assistant

Create a private room, share its link, and chat live. Anyone in the room can ask `@ai` about the conversation.

**[Try it live](https://chat-app-c9q6.onrender.com)** (the free server sleeps when nobody is using it, so the first visit can take about a minute)

![Chat room with an AI answer and a private summary](docs/desktop.png)

## Features

**Rooms**
- Create a room and share its link, with a password if you want one
- The creator lets each new person in, so a forwarded link is not enough
- The creator can remove people, change the password, delete any message, clear the chat or delete the room
- Messages, online users and AI answers stay inside their own room
- A public room is open to everyone

**Chat**
- Live messages, joined/left notices, typing indicator and online users
- The last 50 messages load when you join
- Delete your own messages, and the AI answers to your questions
- Reconnects on its own and works on mobile

**AI (Google Gemini)**
- `@ai` answers in the room, and the reply appears as it is written
- The AI can search old messages in MongoDB when the answer is not in the recent ones
- **Catch me up** gives a summary that only you can see
- A backup model takes over when the main one is busy

**Safety**
- The server checks every message: not empty, 500 characters at most
- Limits per tab: 5 messages in 10 seconds, 3 AI requests a minute
- Limits per IP address, so refreshing the page does not reset them
- Room passwords are saved only as salted scrypt hashes, and guessing is limited
- A daily AI limit for the whole app (50 by default)

<img src="docs/mobile.png" alt="The chat room on a phone" width="280">

## Built with

React, Vite, Node.js, Express, Socket.IO, MongoDB, Mongoose and the Gemini API.

## Run it on your computer

You need Node.js 22 (22.9 or newer), a MongoDB database (local or [Atlas](https://www.mongodb.com/atlas)) and a [Gemini API key](https://aistudio.google.com/apikey). Chat works without the key; only the AI features need it.

1. In the project folder, install the packages:

   ```bash
   npm install
   ```

2. Create your settings file:

   ```bash
   cp server/.env.example server/.env
   ```

3. Fill in `MONGODB_URI` and `GEMINI_API_KEY` in `server/.env`. For a local database, use `mongodb://127.0.0.1:27017/chat-app`.

4. Start the server and the client together:

   ```bash
   npm run dev
   ```

5. Open http://localhost:5173, create a room, and open its link in a second tab with another name.

To try it the way it runs on a live host, with one server for everything (macOS or Linux):

```bash
npm run build && npm start
```

Then open http://localhost:3001.

## Put it online

[render.yaml](render.yaml) holds the settings for [Render](https://render.com). Type `MONGODB_URI` and `GEMINI_API_KEY` in Render's dashboard, and allow Render's outbound IP addresses in MongoDB Atlas.

## How `@ai` works

1. The server saves the question and sends it to Gemini with the last 30 messages.
2. If Gemini needs older messages, it calls a `search_messages` tool. The server runs that search in MongoDB and returns the results.
3. The answer is streamed to everyone over Socket.IO, then saved like any other message.

## Project structure

```
client/src/            React components, one per file
server/index.js        Starts Express, Socket.IO and the database
server/api.js          HTTP requests: create a room, look up a room
server/chat.js         Socket.IO events inside a room
server/Room.js         Room model and passwords
server/Message.js      Message model
server/ai.js           Gemini calls, backup model and error messages
server/searchMessages.js   The search tool the AI can use
server/aiUsage.js      Daily AI limit
server/limits.js       Limits per tab and per IP address
```

## Privacy

There is no login. If the creator turns off approval, anyone with a room's link, and its password if it has one, can read that room. Names are not verified, so check who is asking before you let them in. Your browser keeps a random key that marks your messages as yours; the server saves only a hash of it. A creator key works the same way, so you are the creator only in the browser where you made the room. When someone uses an AI feature, recent messages are sent to Google Gemini. On the free tier, Google may use them to improve its products.

## Next

- Login, so your messages and rooms stay yours on every device
