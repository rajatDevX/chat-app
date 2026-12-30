# Real-time chat with an AI assistant

A public chat room where messages arrive live, and anyone can ask `@ai` about the conversation.

![Chat room with an AI answer and a private summary](docs/desktop.png)

## Features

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

5. Open http://localhost:5173 in two tabs and join with two names.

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
server/index.js        Express and Socket.IO events
server/Message.js      Message model
server/ai.js           Gemini calls, backup model and error messages
server/searchMessages.js   The search tool the AI can use
server/aiUsage.js      Daily AI limit
server/limits.js       Limits per tab and per IP address
```

## Privacy

There is no login, and the room is public. Your browser keeps a random key that marks your messages as yours; the server saves only a hash of it. When someone uses an AI feature, recent messages are sent to Google Gemini. On the free tier, Google may use them to improve its products.

## Next

- Live demo
- Login, so your messages stay yours on every device
- More rooms and private chat
