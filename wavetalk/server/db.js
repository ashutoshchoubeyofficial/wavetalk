import { MongoClient } from "mongodb";


const MONGODB_URI =
  "mongodb://pankajkashyap_db_user:6avZsvMyxE4CL2fm@ac-snyyjzs-shard-00-00.jqasksw.mongodb.net:27017,ac-snyyjzs-shard-00-01.jqasksw.mongodb.net:27017,ac-snyyjzs-shard-00-02.jqasksw.mongodb.net:27017/?ssl=true&authSource=admin";
  let messages = null;

export async function initDb() {
  try {
    const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
    await client.connect();
    messages = client.db("wavetalk").collection("messages");
    await messages.createIndex({ at: 1 });
    console.log("[db] connected to MongoDB");
  } catch (e) {
    console.error("[db] connection failed:", e.message);
    console.error("[db] continuing without persistence");
  }
}

export async function saveMessage(doc) {
  if (!messages) return;
  try {
    await messages.insertOne({ ...doc });
  } catch (e) {
    console.error("[db] save failed:", e.message);
  }
}

export async function markRead(id, username) {
  if (!messages) return;
  try {
    await messages.updateOne({ id }, { $addToSet: { readBy: username } });
  } catch (e) {
    console.error("[db] read-mark failed:", e.message);
  }
}

export async function addReaction(id, emoji, username) {
  if (!messages) return;
  try {
    await messages.updateOne({ id }, { $addToSet: { [`reactions.${emoji}`]: username } });
  } catch (e) {
    console.error("[db] reaction failed:", e.message);
  }
}

export async function removeReaction(id, emoji, username) {
  if (!messages) return;
  try {
    await messages.updateOne({ id }, { $pull: { [`reactions.${emoji}`]: username } });
  } catch (e) {
    console.error("[db] reaction removal failed:", e.message);
  }
}

export async function recentMessages(limit = 50) {
  if (!messages) return [];
  try {
    const rows = await messages
      .find({}, { projection: { _id: 0 } })
      .sort({ at: -1 })
      .limit(limit)
      .toArray();
    return rows.reverse();
  } catch (e) {
    console.error("[db] read failed:", e.message);
    return [];
  }
}