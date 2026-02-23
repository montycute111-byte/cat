const STORAGE_KEY = "catstagram_state_v5";
const LEGACY_STORAGE_KEY_V4 = "catstagram_state_v4";
const LEGACY_STORAGE_KEY_V3 = "catstagram_state_v3";
const LEGACY_STORAGE_KEY_V2 = "catstagram_state_v2";
const LEGACY_STORAGE_KEY_V1 = "catstagram_state_v1";
const BOT_ACCOUNT_IDS = new Set(["user-nori", "user-juniper", "user-pip"]);
const BOT_ACCOUNT_USERNAMES = new Set(["nori", "juniper", "pip"]);

function hashCode(input) {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function buildAvatarDataUrl(seed) {
  const base = String(seed || "cat").trim() || "cat";
  const hash = hashCode(base.toLowerCase());
  const hueA = hash % 360;
  const hueB = (hueA + 55) % 360;
  const initials = base
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "C";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="hsl(${hueA},70%,60%)"/><stop offset="100%" stop-color="hsl(${hueB},70%,45%)"/></linearGradient></defs><rect width="200" height="200" rx="26" fill="url(#g)"/><text x="100" y="115" text-anchor="middle" font-family="Manrope, sans-serif" font-size="74" fill="white" font-weight="800">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function sanitizeUsername(input) {
  return String(input || "")
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9_]/g, "")
    .slice(0, 20);
}

function uniqueUsername(base, used) {
  const cleanBase = sanitizeUsername(base) || "cat";
  if (!used.has(cleanBase)) {
    used.add(cleanBase);
    return cleanBase;
  }
  let i = 1;
  while (used.has(`${cleanBase}${i}`)) {
    i += 1;
  }
  const value = `${cleanBase}${i}`;
  used.add(value);
  return value;
}

function normalizeCommentNode(node) {
  return {
    id: node.id || crypto.randomUUID(),
    authorId: node.authorId || null,
    authorName: node.authorName || null,
    text: String(node.text || ""),
    replies: Array.isArray(node.replies) ? node.replies.map(normalizeCommentNode) : []
  };
}

function normalizeChatMessageNode(node) {
  return {
    id: node.id || crypto.randomUUID(),
    senderId: node.senderId || null,
    text: String(node.text || ""),
    createdAt: node.createdAt || new Date().toISOString()
  };
}

function normalizeChatNode(node) {
  return {
    id: node.id || crypto.randomUUID(),
    memberIds: Array.isArray(node.memberIds) ? node.memberIds.slice(0, 2) : [],
    messages: Array.isArray(node.messages) ? node.messages.map(normalizeChatMessageNode) : []
  };
}

function createSeedState() {
  return {
    users: [],
    currentUserId: null,
    chats: [],
    posts: []
  };
}

function finalizeState(raw) {
  const users = Array.isArray(raw?.users)
    ? raw.users.map((user) => {
        const petName = user?.profile?.petName || user?.username || "Unknown Cat";
        const normalizedUsername = sanitizeUsername(user.username || petName) || "cat";
        return {
          id: user.id || crypto.randomUUID(),
          username: normalizedUsername,
          password: String(user.password || "meow1234"),
          followingIds: Array.isArray(user.followingIds) ? user.followingIds.slice() : [],
          isBot: Boolean(user.isBot) || BOT_ACCOUNT_IDS.has(user.id) || BOT_ACCOUNT_USERNAMES.has(normalizedUsername),
          profile: {
            petName,
            breed: user?.profile?.breed || "Unknown Breed",
            bio: user?.profile?.bio || "",
            avatarUrl: user?.profile?.avatarUrl || buildAvatarDataUrl(petName)
          }
        };
      })
    : [];

  const realUsers = users.filter((user) => !user.isBot);
  const idSet = new Set(realUsers.map((user) => user.id));
  for (const user of realUsers) {
    user.followingIds = [...new Set(user.followingIds)].filter((id) => idSet.has(id) && id !== user.id);
  }

  const posts = Array.isArray(raw?.posts)
    ? raw.posts.map((post) => ({
        id: post.id || crypto.randomUUID(),
        ownerId: post.ownerId,
        imageUrl: post.imageUrl || "",
        caption: post.caption || "",
        likedBy: Array.isArray(post.likedBy) ? post.likedBy.filter((id) => idSet.has(id)) : [],
        comments: Array.isArray(post.comments) ? post.comments.map(normalizeCommentNode) : []
      }))
        .filter((post) => idSet.has(post.ownerId))
    : [];

  const chats = Array.isArray(raw?.chats)
    ? raw.chats
        .map(normalizeChatNode)
        .filter((chat) => chat.memberIds.length === 2)
        .map((chat) => ({
          ...chat,
          memberIds: [...new Set(chat.memberIds)].filter((id) => idSet.has(id)),
          messages: chat.messages.filter((message) => idSet.has(message.senderId))
        }))
        .filter((chat) => chat.memberIds.length === 2)
    : [];

  return {
    users: realUsers,
    currentUserId: idSet.has(raw?.currentUserId) ? raw.currentUserId : null,
    chats,
    posts
  };
}

function migrateV3(v3State) {
  const used = new Set();
  const users = Array.isArray(v3State.users)
    ? v3State.users.map((user) => {
        const username = uniqueUsername(user.username || user.profile?.petName || "cat", used);
        const petName = user.profile?.petName || username;
        return {
          id: user.id || crypto.randomUUID(),
          username,
          password: String(user.password || "meow1234"),
          followingIds: [],
          profile: {
            petName,
            breed: user.profile?.breed || "Unknown Breed",
            bio: user.profile?.bio || "",
            avatarUrl: user.profile?.avatarUrl || buildAvatarDataUrl(petName)
          }
        };
      })
    : [];

  const posts = Array.isArray(v3State.posts)
    ? v3State.posts.map((post) => ({
        id: post.id || crypto.randomUUID(),
        ownerId: post.ownerId,
        imageUrl: post.imageUrl || "",
        caption: post.caption || "",
        likedBy: Array.isArray(post.likedBy) ? post.likedBy : [],
        comments: Array.isArray(post.comments) ? post.comments.map(normalizeCommentNode) : []
      }))
    : [];

  return { users, currentUserId: v3State.currentUserId || null, chats: [], posts };
}

function migrateV2(v2State) {
  const used = new Set();
  const users = Array.isArray(v2State.users)
    ? v2State.users.map((user) => {
        const fromEmail = String(user.email || "").split("@")[0];
        const username = uniqueUsername(user.username || fromEmail || user.profile?.petName || "cat", used);
        const petName = user.profile?.petName || username;
        return {
          id: user.id || crypto.randomUUID(),
          username,
          password: String(user.password || "meow1234"),
          followingIds: [],
          profile: {
            petName,
            breed: user.profile?.breed || "Unknown Breed",
            bio: user.profile?.bio || "",
            avatarUrl: buildAvatarDataUrl(petName)
          }
        };
      })
    : [];

  const posts = Array.isArray(v2State.posts)
    ? v2State.posts.map((post) => ({
        id: post.id || crypto.randomUUID(),
        ownerId: post.ownerId,
        imageUrl: post.imageUrl || "",
        caption: post.caption || "",
        likedBy: Array.isArray(post.likedBy) ? post.likedBy : [],
        comments: Array.isArray(post.comments) ? post.comments.map(normalizeCommentNode) : []
      }))
    : [];

  return { users, currentUserId: v2State.currentUserId || null, chats: [], posts };
}

function migrateV1(v1State) {
  const used = new Set();
  const users = [];
  const ownerMap = new Map();

  function ensureUser(name, breed = "Cat") {
    const key = `${name}::${breed}`;
    if (ownerMap.has(key)) {
      return ownerMap.get(key);
    }

    const username = uniqueUsername(name || "cat", used);
    const id = crypto.randomUUID();
    users.push({
      id,
      username,
      password: "meow1234",
      followingIds: [],
      profile: {
        petName: name || "Unknown Cat",
        breed,
        bio: "",
        avatarUrl: buildAvatarDataUrl(name || username)
      }
    });

    ownerMap.set(key, id);
    return id;
  }

  const meId = ensureUser(v1State.profile?.petName || "mycat", v1State.profile?.breed || "Cat");
  const me = users.find((u) => u.id === meId);
  if (me) {
    me.profile.bio = v1State.profile?.bio || "";
  }

  function mapComment(node) {
    const authorId = ensureUser(node.author || "Unknown Cat", "Cat");
    return {
      id: node.id || crypto.randomUUID(),
      authorId,
      authorName: null,
      text: String(node.text || ""),
      replies: Array.isArray(node.replies) ? node.replies.map(mapComment) : []
    };
  }

  const posts = Array.isArray(v1State.posts)
    ? v1State.posts.map((post) => ({
        id: post.id || crypto.randomUUID(),
        ownerId: ensureUser(post.ownerName || "Unknown Cat", post.ownerBreed || "Cat"),
        imageUrl: post.imageUrl || "",
        caption: post.caption || "",
        likedBy: [],
        comments: Array.isArray(post.comments) ? post.comments.map(mapComment) : []
      }))
    : [];

  return { users, currentUserId: meId, chats: [], posts };
}

function loadState() {
  try {
    const v5Raw = localStorage.getItem(STORAGE_KEY);
    if (v5Raw) {
      const parsed = JSON.parse(v5Raw);
      return finalizeState(parsed);
    }

    const v4Raw = localStorage.getItem(LEGACY_STORAGE_KEY_V4);
    if (v4Raw) {
      return finalizeState(JSON.parse(v4Raw));
    }

    const v3Raw = localStorage.getItem(LEGACY_STORAGE_KEY_V3);
    if (v3Raw) {
      return finalizeState(migrateV3(JSON.parse(v3Raw)));
    }

    const v2Raw = localStorage.getItem(LEGACY_STORAGE_KEY_V2);
    if (v2Raw) {
      return finalizeState(migrateV2(JSON.parse(v2Raw)));
    }

    const v1Raw = localStorage.getItem(LEGACY_STORAGE_KEY_V1);
    if (v1Raw) {
      return finalizeState(migrateV1(JSON.parse(v1Raw)));
    }

    return finalizeState(createSeedState());
  } catch {
    return finalizeState(createSeedState());
  }
}

const state = loadState();
let selectedProfileUserId = state.currentUserId || state.users[0]?.id || null;
let selectedChatFriendId = null;

const signupForm = document.getElementById("signupForm");
const loginForm = document.getElementById("loginForm");
const logoutBtn = document.getElementById("logoutBtn");
const authForms = document.getElementById("authForms");
const authStatusText = document.getElementById("authStatusText");
const authError = document.getElementById("authError");

const profileForm = document.getElementById("profileForm");
const postForm = document.getElementById("postForm");
const postError = document.getElementById("postError");
const accountSearch = document.getElementById("accountSearch");
const usersList = document.getElementById("usersList");
const friendsList = document.getElementById("friendsList");
const messageFriendsList = document.getElementById("messageFriendsList");
const messageThread = document.getElementById("messageThread");
const messageForm = document.getElementById("messageForm");
const messageInput = document.getElementById("messageInput");
const messageError = document.getElementById("messageError");

const feed = document.getElementById("feed");
const postTemplate = document.getElementById("postTemplate");

const profileAvatar = document.getElementById("profileAvatar");
const profileName = document.getElementById("profileName");
const profileBreed = document.getElementById("profileBreed");
const profileBio = document.getElementById("profileBio");

const publicProfileCard = document.getElementById("publicProfileCard");
const publicProfileAvatar = document.getElementById("publicProfileAvatar");
const publicProfileName = document.getElementById("publicProfileName");
const publicProfileMeta = document.getElementById("publicProfileMeta");
const publicProfileBio = document.getElementById("publicProfileBio");
const publicProfileStats = document.getElementById("publicProfileStats");
const publicProfilePosts = document.getElementById("publicProfilePosts");
const followBtn = document.getElementById("followBtn");

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

function getUserById(userId) {
  return state.users.find((user) => user.id === userId) || null;
}

function getCurrentUser() {
  return getUserById(state.currentUserId);
}

function getFollowers(userId) {
  return state.users.filter((user) => user.followingIds.includes(userId));
}

function getFriends(userId) {
  const user = getUserById(userId);
  if (!user) {
    return [];
  }
  return user.followingIds
    .map((id) => getUserById(id))
    .filter((target) => target && target.followingIds.includes(userId));
}

function areFriends(userAId, userBId) {
  const userA = getUserById(userAId);
  const userB = getUserById(userBId);
  if (!userA || !userB) {
    return false;
  }
  return userA.followingIds.includes(userBId) && userB.followingIds.includes(userAId);
}

function getChatBetween(userAId, userBId) {
  return (
    state.chats.find(
      (chat) =>
        chat.memberIds.length === 2 &&
        chat.memberIds.includes(userAId) &&
        chat.memberIds.includes(userBId)
    ) || null
  );
}

function getOrCreateChat(userAId, userBId) {
  const existing = getChatBetween(userAId, userBId);
  if (existing) {
    return existing;
  }

  const created = {
    id: crypto.randomUUID(),
    memberIds: [userAId, userBId],
    messages: []
  };
  state.chats.push(created);
  return created;
}

function formatMessageTime(timestamp) {
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function looksLikeCatPost(caption) {
  const combined = caption.toLowerCase();
  const catHints = ["cat", "kitten", "feline", "meow", "tabby", "siamese", "maine-coon", "cataas"];
  return catHints.some((hint) => combined.includes(hint));
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const rawDataUrl = String(reader.result);
      try {
        const compressedDataUrl = await compressDataUrl(rawDataUrl, 1400, 0.82);
        resolve(compressedDataUrl.length < rawDataUrl.length ? compressedDataUrl : rawDataUrl);
      } catch {
        resolve(rawDataUrl);
      }
    };
    reader.onerror = () => reject(new Error("Unable to read selected image file."));
    reader.readAsDataURL(file);
  });
}

function compressDataUrl(dataUrl, maxSizePx = 1400, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const largest = Math.max(img.width, img.height);
      const scale = largest > maxSizePx ? maxSizePx / largest : 1;
      const outWidth = Math.max(1, Math.round(img.width * scale));
      const outHeight = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = outWidth;
      canvas.height = outHeight;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas context unavailable"));
        return;
      }

      ctx.drawImage(img, 0, 0, outWidth, outHeight);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => reject(new Error("Unable to process image."));
    img.src = dataUrl;
  });
}

function setFormEnabled(form, enabled) {
  for (const field of form.querySelectorAll("input, textarea, button")) {
    field.disabled = !enabled;
  }
}

function ensureLoggedIn(errorNode, message) {
  const user = getCurrentUser();
  if (user) {
    return user;
  }
  if (errorNode) {
    errorNode.textContent = message;
  }
  return null;
}

function authorNameForNode(node) {
  if (node.authorName) {
    return node.authorName;
  }
  const author = getUserById(node.authorId);
  return author?.profile?.petName || "Unknown Cat";
}

function openUserProfile(userId) {
  if (!getUserById(userId)) {
    return;
  }
  selectedProfileUserId = userId;
  renderPublicProfile();
  publicProfileCard.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderAuth() {
  const user = getCurrentUser();
  authError.textContent = "";

  if (user) {
    authStatusText.textContent = `Logged in as @${user.username}`;
    authForms.classList.add("hidden");
    logoutBtn.classList.remove("hidden");
  } else {
    authStatusText.textContent = "Sign up or log in to post photos, like, comment, and follow.";
    authForms.classList.remove("hidden");
    logoutBtn.classList.add("hidden");
  }
}

function renderProfile() {
  const user = getCurrentUser();

  if (!user) {
    profileAvatar.src = buildAvatarDataUrl("cat");
    profileName.textContent = "No profile selected";
    profileBreed.textContent = "Log in to view/edit your pet profile.";
    profileBio.textContent = "";

    profileForm.reset();
    setFormEnabled(profileForm, false);
    setFormEnabled(postForm, false);
    return;
  }

  profileAvatar.src = user.profile.avatarUrl || buildAvatarDataUrl(user.profile.petName || user.username);
  profileName.textContent = user.profile.petName;
  profileBreed.textContent = user.profile.breed;
  profileBio.textContent = user.profile.bio || "No bio yet.";

  profileForm.petName.value = user.profile.petName;
  profileForm.breed.value = user.profile.breed;
  profileForm.bio.value = user.profile.bio;

  setFormEnabled(profileForm, true);
  setFormEnabled(postForm, true);
}

function renderCommunity() {
  usersList.innerHTML = "";
  const currentUser = getCurrentUser();
  const term = accountSearch.value.trim().toLowerCase();

  const visibleUsers = state.users
    .slice()
    .sort((a, b) => a.profile.petName.localeCompare(b.profile.petName))
    .filter((user) => {
      if (!term) {
        return true;
      }
      const haystack = `${user.username} ${user.profile.petName} ${user.profile.breed}`.toLowerCase();
      return haystack.includes(term);
    });

  if (visibleUsers.length === 0) {
    const empty = document.createElement("p");
    empty.className = "meta";
    empty.textContent = "No accounts match that search.";
    usersList.appendChild(empty);
  } else {
    visibleUsers.forEach((user) => {
      const row = document.createElement("div");
      row.className = "user-row";

      const viewBtn = document.createElement("button");
      viewBtn.type = "button";
      viewBtn.className = "view-profile-btn";
      const followers = getFollowers(user.id).length;
      viewBtn.textContent = `${user.profile.petName} (@${user.username}) • ${followers} followers`;
      if (selectedProfileUserId === user.id) {
        viewBtn.classList.add("secondary");
      }
      viewBtn.addEventListener("click", () => {
        selectedProfileUserId = user.id;
        renderPublicProfile();
        renderCommunity();
      });
      row.appendChild(viewBtn);

      const followInlineBtn = document.createElement("button");
      followInlineBtn.type = "button";
      followInlineBtn.className = "follow-inline-btn";

      if (!currentUser) {
        followInlineBtn.disabled = true;
        followInlineBtn.textContent = "Log in";
        followInlineBtn.classList.add("secondary");
      } else if (currentUser.id === user.id) {
        followInlineBtn.disabled = true;
        followInlineBtn.textContent = "You";
        followInlineBtn.classList.add("secondary");
      } else {
        const isFollowing = currentUser.followingIds.includes(user.id);
        followInlineBtn.textContent = isFollowing ? "Following" : "Follow";
        followInlineBtn.classList.toggle("secondary", isFollowing);
        followInlineBtn.addEventListener("click", () => {
          if (currentUser.followingIds.includes(user.id)) {
            currentUser.followingIds = currentUser.followingIds.filter((id) => id !== user.id);
          } else {
            currentUser.followingIds.push(user.id);
          }
          saveState();
          renderAll();
        });
      }

      row.appendChild(followInlineBtn);
      usersList.appendChild(row);
    });
  }

  friendsList.innerHTML = "";
  if (!currentUser) {
    const li = document.createElement("li");
    li.textContent = "Log in to see your friends.";
    friendsList.appendChild(li);
    return;
  }

  const friends = getFriends(currentUser.id);
  if (friends.length === 0) {
    const li = document.createElement("li");
    li.textContent = "No friends yet. Follow cats who follow you back.";
    friendsList.appendChild(li);
    return;
  }

  friends.forEach((friend) => {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.textContent = `${friend.profile.petName} (@${friend.username})`;
    button.addEventListener("click", () => openUserProfile(friend.id));
    li.appendChild(button);
    friendsList.appendChild(li);
  });
}

function renderMessages() {
  messageFriendsList.innerHTML = "";
  messageThread.innerHTML = "";
  messageError.textContent = "";

  const currentUser = getCurrentUser();
  if (!currentUser) {
    setFormEnabled(messageForm, false);
    messageThread.innerHTML = '<p class="meta">Log in to message your friends.</p>';
    return;
  }

  setFormEnabled(messageForm, true);
  const friends = getFriends(currentUser.id);
  if (friends.length === 0) {
    setFormEnabled(messageForm, false);
    messageThread.innerHTML = '<p class="meta">No friends yet. Follow each other to unlock messages.</p>';
    return;
  }

  if (!friends.some((friend) => friend.id === selectedChatFriendId)) {
    selectedChatFriendId = friends[0].id;
  }

  friends
    .slice()
    .sort((a, b) => a.profile.petName.localeCompare(b.profile.petName))
    .forEach((friend) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "message-friend-btn";
      button.textContent = `${friend.profile.petName} (@${friend.username})`;
      if (friend.id === selectedChatFriendId) {
        button.classList.add("secondary");
      }
      button.addEventListener("click", () => {
        selectedChatFriendId = friend.id;
        renderMessages();
      });
      messageFriendsList.appendChild(button);
    });

  const friend = getUserById(selectedChatFriendId);
  if (!friend || !areFriends(currentUser.id, friend.id)) {
    setFormEnabled(messageForm, false);
    messageThread.innerHTML = '<p class="meta">Select a friend to start messaging.</p>';
    return;
  }

  const chat = getOrCreateChat(currentUser.id, friend.id);
  if (chat.messages.length === 0) {
    messageThread.innerHTML = `<p class="meta">Start chatting with ${escapeHtml(friend.profile.petName)}.</p>`;
    return;
  }

  chat.messages.forEach((message) => {
    const sender = getUserById(message.senderId);
    const bubble = document.createElement("article");
    bubble.className = `message-bubble ${message.senderId === currentUser.id ? "mine" : ""}`.trim();

    const text = document.createElement("p");
    text.textContent = message.text;
    bubble.appendChild(text);

    const meta = document.createElement("p");
    meta.className = "message-meta";
    meta.textContent = `${sender?.profile?.petName || "Unknown"} • ${formatMessageTime(message.createdAt)}`;
    bubble.appendChild(meta);

    messageThread.appendChild(bubble);
  });

  messageThread.scrollTop = messageThread.scrollHeight;
}

function renderPublicProfile() {
  const currentUser = getCurrentUser();
  const fallbackId = currentUser?.id || state.users[0]?.id || null;
  const target = getUserById(selectedProfileUserId) || getUserById(fallbackId);

  if (!target) {
    publicProfileCard.classList.add("hidden");
    return;
  }

  publicProfileCard.classList.remove("hidden");
  selectedProfileUserId = target.id;

  const userPosts = state.posts.filter((post) => post.ownerId === target.id);
  const followers = getFollowers(target.id);
  const following = target.followingIds.map((id) => getUserById(id)).filter(Boolean);
  const friends = getFriends(target.id);

  publicProfileAvatar.src = target.profile.avatarUrl || buildAvatarDataUrl(target.profile.petName || target.username);
  publicProfileName.textContent = `${target.profile.petName} (@${target.username})`;
  publicProfileMeta.textContent = target.profile.breed;
  publicProfileBio.textContent = target.profile.bio || "No bio yet.";
  publicProfileStats.textContent = `${userPosts.length} posts • ${followers.length} followers • ${following.length} following • ${friends.length} friends`;

  if (!currentUser) {
    followBtn.onclick = null;
    followBtn.disabled = true;
    followBtn.classList.add("secondary");
    followBtn.textContent = "Log in to follow";
  } else if (currentUser.id === target.id) {
    followBtn.onclick = null;
    followBtn.disabled = true;
    followBtn.classList.add("secondary");
    followBtn.textContent = "This is you";
  } else {
    const isFollowing = currentUser.followingIds.includes(target.id);
    followBtn.disabled = false;
    followBtn.classList.toggle("secondary", isFollowing);
    followBtn.textContent = isFollowing ? "Following" : "Follow";
    followBtn.onclick = () => {
      if (currentUser.followingIds.includes(target.id)) {
        currentUser.followingIds = currentUser.followingIds.filter((id) => id !== target.id);
      } else {
        currentUser.followingIds.push(target.id);
      }
      saveState();
      renderAll();
    };
  }

  publicProfilePosts.innerHTML = "";
  if (userPosts.length === 0) {
    const empty = document.createElement("p");
    empty.className = "meta";
    empty.textContent = "No posts yet.";
    publicProfilePosts.appendChild(empty);
  } else {
    userPosts.forEach((post) => {
      const img = document.createElement("img");
      img.className = "post-thumb";
      img.src = post.imageUrl;
      img.alt = `${target.profile.petName} post`;
      img.loading = "lazy";
      publicProfilePosts.appendChild(img);
    });
  }
}

function renderComments(nodes, mount, postId, depth = 0) {
  for (const node of nodes) {
    const li = document.createElement("li");
    li.className = "comment";
    li.style.setProperty("--depth", String(depth));

    const text = document.createElement("p");
    text.innerHTML = `<strong>${escapeHtml(authorNameForNode(node))}:</strong> ${escapeHtml(node.text)}`;
    li.appendChild(text);

    const replyBtn = document.createElement("button");
    replyBtn.type = "button";
    replyBtn.className = "reply-btn";
    replyBtn.textContent = "Reply";
    li.appendChild(replyBtn);

    const replyForm = document.createElement("form");
    replyForm.className = "reply-form hidden";
    replyForm.innerHTML =
      '<input name="reply" type="text" maxlength="120" placeholder="Reply as your pet..." required /><button type="submit">Send</button>';
    li.appendChild(replyForm);

    if (!getCurrentUser()) {
      replyBtn.disabled = true;
      replyBtn.textContent = "Log in to reply";
    }

    replyBtn.addEventListener("click", () => {
      if (!ensureLoggedIn(authError, "Log in to reply to comments.")) {
        return;
      }
      replyForm.classList.toggle("hidden");
      if (!replyForm.classList.contains("hidden")) {
        replyForm.reply.focus();
      }
    });

    replyForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const user = ensureLoggedIn(authError, "Log in to reply to comments.");
      if (!user) {
        return;
      }

      const value = replyForm.reply.value.trim();
      if (!value) {
        return;
      }

      const post = state.posts.find((item) => item.id === postId);
      if (!post) {
        return;
      }

      node.replies.push({
        id: crypto.randomUUID(),
        authorId: user.id,
        authorName: null,
        text: value,
        replies: []
      });

      saveState();
      renderFeed();
      renderPublicProfile();
    });

    const replyList = document.createElement("ul");
    replyList.className = "reply-list";
    renderComments(node.replies, replyList, postId, depth + 1);
    li.appendChild(replyList);

    mount.appendChild(li);
  }
}

function renderFeed() {
  feed.innerHTML = "";
  const currentUser = getCurrentUser();
  const postsToRender = currentUser
    ? [
        ...state.posts.filter((post) => post.ownerId === currentUser.id),
        ...state.posts.filter((post) => post.ownerId !== currentUser.id)
      ]
    : state.posts;

  postsToRender.forEach((post) => {
    const fragment = postTemplate.content.cloneNode(true);

    const owner = getUserById(post.ownerId);
    const ownerProfile = owner?.profile || {
      petName: "Unknown Cat",
      breed: "Unknown Breed",
      avatarUrl: buildAvatarDataUrl("unknown")
    };

    const avatar = fragment.querySelector(".avatar");
    avatar.src = ownerProfile.avatarUrl || buildAvatarDataUrl(ownerProfile.petName);
    avatar.style.cursor = "pointer";
    avatar.addEventListener("click", () => openUserProfile(post.ownerId));

    const authorLink = fragment.querySelector(".author-link");
    authorLink.textContent = ownerProfile.petName;
    authorLink.addEventListener("click", () => openUserProfile(post.ownerId));

    fragment.querySelector(".meta").textContent = `${ownerProfile.breed} • @${owner?.username || "unknown"}`;

    const image = fragment.querySelector(".post-image");
    image.src = post.imageUrl;
    image.onerror = () => {
      image.src = "https://placehold.co/900x900?text=Cat+Photo+Missing";
    };

    fragment.querySelector(".caption").textContent = post.caption;
    fragment.querySelector(".likes").textContent = `${post.likedBy.length} likes`;

    const likeBtn = fragment.querySelector(".like-btn");
    if (!currentUser) {
      likeBtn.disabled = true;
      likeBtn.textContent = "Log in to like";
    } else if (post.ownerId === currentUser.id) {
      likeBtn.disabled = true;
      likeBtn.textContent = "Your post";
    } else {
      const likedByMe = post.likedBy.includes(currentUser.id);
      if (likedByMe) {
        likeBtn.classList.add("liked");
        likeBtn.textContent = "Liked";
      }

      likeBtn.addEventListener("click", () => {
        if (post.likedBy.includes(currentUser.id)) {
          post.likedBy = post.likedBy.filter((id) => id !== currentUser.id);
        } else {
          post.likedBy.push(currentUser.id);
        }
        saveState();
        renderFeed();
        renderPublicProfile();
      });
    }

    const comments = fragment.querySelector(".comments");
    renderComments(post.comments, comments, post.id);

    const commentForm = fragment.querySelector(".comment-form");
    const commentInput = commentForm.comment;

    if (!currentUser) {
      commentInput.disabled = true;
      commentInput.placeholder = "Log in to comment";
      commentForm.querySelector("button").disabled = true;
    }

    commentForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const user = ensureLoggedIn(authError, "Log in to comment.");
      if (!user) {
        return;
      }

      const value = commentInput.value.trim();
      if (!value) {
        return;
      }

      post.comments.push({
        id: crypto.randomUUID(),
        authorId: user.id,
        authorName: null,
        text: value,
        replies: []
      });

      saveState();
      renderFeed();
      renderPublicProfile();
    });

    feed.appendChild(fragment);
  });
}

function renderAll() {
  renderAuth();
  renderProfile();
  renderCommunity();
  renderMessages();
  renderPublicProfile();
  renderFeed();
}

signupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  authError.textContent = "";

  const username = sanitizeUsername(signupForm.username.value);
  const password = signupForm.password.value;
  const petName = signupForm.petName.value.trim() || "My Cat";
  const breed = signupForm.breed.value.trim() || "Unknown Breed";
  const bio = signupForm.bio.value.trim();

  if (!username) {
    authError.textContent = "Username must use letters, numbers, or underscore.";
    return;
  }

  if (state.users.some((user) => user.username === username)) {
    authError.textContent = "That username is taken. Choose another.";
    return;
  }

  const newUser = {
    id: crypto.randomUUID(),
    username,
    password,
    followingIds: [],
    profile: {
      petName,
      breed,
      bio,
      avatarUrl: buildAvatarDataUrl(petName)
    }
  };

  state.users.push(newUser);
  state.currentUserId = newUser.id;
  selectedProfileUserId = newUser.id;
  selectedChatFriendId = null;

  signupForm.reset();
  loginForm.reset();
  saveState();
  renderAll();
});

loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  authError.textContent = "";

  const username = sanitizeUsername(loginForm.username.value);
  const password = loginForm.password.value;

  const user = state.users.find((candidate) => candidate.username === username && candidate.password === password);
  if (!user) {
    authError.textContent = "Invalid username or password.";
    return;
  }

  state.currentUserId = user.id;
  selectedProfileUserId = user.id;
  selectedChatFriendId = null;
  loginForm.reset();
  saveState();
  renderAll();
});

logoutBtn.addEventListener("click", () => {
  state.currentUserId = null;
  selectedChatFriendId = null;
  saveState();
  renderAll();
});

messageForm.addEventListener("submit", (event) => {
  event.preventDefault();
  messageError.textContent = "";

  const currentUser = ensureLoggedIn(messageError, "Log in to send messages.");
  if (!currentUser) {
    return;
  }

  const friend = getUserById(selectedChatFriendId);
  if (!friend || !areFriends(currentUser.id, friend.id)) {
    messageError.textContent = "You can only message mutual friends.";
    renderMessages();
    return;
  }

  const text = messageInput.value.trim();
  if (!text) {
    return;
  }

  const chat = getOrCreateChat(currentUser.id, friend.id);
  chat.messages.push({
    id: crypto.randomUUID(),
    senderId: currentUser.id,
    text,
    createdAt: new Date().toISOString()
  });

  messageForm.reset();
  saveState();
  renderMessages();
});

accountSearch.addEventListener("input", () => {
  renderCommunity();
});

profileForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const user = ensureLoggedIn(authError, "Log in to edit your profile.");
  if (!user) {
    return;
  }

  user.profile.petName = profileForm.petName.value.trim() || "My Cat";
  user.profile.breed = profileForm.breed.value.trim() || "Unknown Breed";
  user.profile.bio = profileForm.bio.value.trim();
  user.profile.avatarUrl = buildAvatarDataUrl(user.profile.petName);

  saveState();
  renderAll();
});

postForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  postError.textContent = "";

  const user = ensureLoggedIn(postError, "Sign up or log in to post photos.");
  if (!user) {
    return;
  }

  const imageFile = postForm.imageFile.files?.[0];
  let caption = postForm.caption.value.trim();

  if (!imageFile) {
    postError.textContent = "Choose a photo file from your device.";
    return;
  }

  if (!imageFile.type.startsWith("image/")) {
    postError.textContent = "Only image files are allowed.";
    return;
  }

  if (!looksLikeCatPost(caption)) {
    caption = `${caption} #cat`;
  }

  let imageUrl = "";
  try {
    imageUrl = await readFileAsDataUrl(imageFile);
  } catch {
    postError.textContent = "Could not read this image file. Try another photo.";
    return;
  }

  state.posts.unshift({
    id: crypto.randomUUID(),
    ownerId: user.id,
    imageUrl,
    caption,
    likedBy: [],
    comments: []
  });

  postForm.reset();
  const saved = saveState();
  if (!saved) {
    postError.textContent =
      "Posted for this session, but browser storage is full. Smaller photos will save reliably.";
  }
  renderAll();
});

renderAll();
