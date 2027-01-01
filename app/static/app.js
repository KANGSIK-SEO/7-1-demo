const $ = (id) => document.getElementById(id);
const chatLog = $("chat-log");

// 로그인 상태에 맞게 로그인 화면과 대화 화면을 바꾼다
function show(loggedIn, email) {
    $("auth-panel").hidden = loggedIn;
    $("chat-panel").hidden = !loggedIn;
    $("logout-btn").hidden = !loggedIn;
    $("status-bar").textContent = loggedIn ? `${email} 님` : "로그인이 필요합니다";
}

// 서버에 JSON 요청을 보내고 { ok, status, data }로 정리해 돌려준다
async function api(path, options = {}) {
    const res = await fetch(path, {
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        ...options,
    });
    let data = {};
    try {
        data = await res.json();
    } catch {
        /* 본문 없음 */
    }
    return { ok: res.ok, status: res.status, data };
}

// 로그인(login)이나 회원가입(signup)을 요청한다
async function submitAuth(kind) {
    $("auth-error").textContent = "";
    const { ok, data } = await api(`/api/auth/${kind}`, {
        method: "POST",
        body: JSON.stringify({ email: $("email").value, password: $("password").value }),
    });
    if (!ok) {
        $("auth-error").textContent = data.error?.message || "요청에 실패했습니다.";
        return;
    }
    $("password").value = "";
    show(true, data.user.email);
}

// 대화창에 말풍선을 하나 붙이고 맨 아래로 내린다
function addMessage(kind, text) {
    const div = document.createElement("div");
    div.className = `message ${kind}`;
    div.textContent = text; // 사용자·AI 텍스트는 항상 textContent로 넣어 XSS를 막는다
    chatLog.appendChild(div);
    chatLog.scrollTop = chatLog.scrollHeight;
    return div;
}

// 클래스와 글자를 넣은 요소를 만든다. 글자는 항상 textContent로 넣어 XSS를 막는다
function createElement(tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
}

// 원본 이미지와 출처 페이지로 가는 링크 줄을 만든다
function createLinks(work) {
    const links = document.createElement("div");
    [
        ["원본 이미지", work.image_url],
        ["출처 페이지", work.source_url],
    ].forEach(([label, href], index) => {
        if (index) links.append(" · ");
        const a = document.createElement("a");
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = label;
        links.append(a);
    });
    return links;
}

// 작품 하나를 이미지·제목·작가·라이선스·링크가 있는 카드로 만든다
function createCard(work, index) {
    const card = document.createElement("div");
    card.className = "card";
    const img = document.createElement("img");
    img.loading = "lazy";
    img.alt = work.title;
    img.src = work.thumbnail_url || work.image_url;
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.append(
        createElement("div", "title", `[${index + 1}] ${work.title}`),
        createElement("div", "sub", [work.artist, work.date_display].filter(Boolean).join(" · ")),
        createElement("span", "badge", `${work.license} · ${work.source.toUpperCase()}`),
        createLinks(work),
    );
    card.append(img, meta);
    return card;
}

// 추천 작품들을 대화 아래에 카드로 붙인다
function addCards(works) {
    if (!works.length) return;
    const wrap = document.createElement("div");
    wrap.className = "cards";
    wrap.append(...works.map(createCard));
    chatLog.appendChild(wrap);
    chatLog.scrollTop = chatLog.scrollHeight;
}

$("chat-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const message = $("message-input").value.trim();
    if (!message) return; // 빈 입력 차단 (서버에서도 검증)
    $("message-input").value = "";
    addMessage("user", message);
    const pending = addMessage("bot typing", "명화를 찾는 중…");
    $("send-btn").disabled = true;
    const { ok, status, data } = await api("/api/chat", {
        method: "POST",
        body: JSON.stringify({ message }),
    });
    pending.remove();
    $("send-btn").disabled = false;
    if (status === 401) {
        show(false);
        return;
    }
    if (!ok) {
        addMessage(
            "bot error",
            `${data.error?.message || "오류가 발생했습니다."} (${data.error?.code || status})`,
        );
        return;
    }
    addMessage("bot", data.reply);
    addCards(data.artworks);
});

$("login-btn").addEventListener("click", () => submitAuth("login"));
$("signup-btn").addEventListener("click", () => submitAuth("signup"));
$("logout-btn").addEventListener("click", async () => {
    await api("/api/auth/logout", { method: "POST" });
    show(false);
});

// 처음 열 때 이미 로그인돼 있는지 확인한다
(async () => {
    const { ok, data } = await api("/api/me");
    show(ok, ok ? data.user.email : "");
})();
