import { IInputs, IOutputs } from "./generated/ManifestTypes";

// ─── Types ───────────────────────────────────────────────────────────────────

interface AgentAction {
    id: string;
    label: string;
    payload?: unknown;
}

interface AgentResponse {
    summary?: string;
    suggestedActions?: AgentAction[];
    adaptiveCards?: { id: string; cardJson: unknown }[];
    traceId?: string;
    conversationId?: string;
}

interface AgentConfig {
    agentKey?: string;
    directLineSecret?: string;
}

// Direct Line activity (subset)
interface DirectLineActivity {
    type: string;
    from?: { id?: string };
    text?: string;
}

// Minimal Adaptive Card types
interface ACElement { type: string; [k: string]: unknown; }
interface ACCard {
    type?: string;
    body?: ACElement[];
    actions?: ACElement[];
}

// ─── Control ─────────────────────────────────────────────────────────────────

export class CopilotAgentControl implements ComponentFramework.StandardControl<IInputs, IOutputs> {
    private context!: ComponentFramework.Context<IInputs>;
    private container!: HTMLDivElement;
    private threadEl!: HTMLDivElement;
    private inputEl!: HTMLTextAreaElement;
    private sendBtn!: HTMLButtonElement;

    /** Copilot Studio conversation ID — blank on first turn, then reused. */
    private conversationId = "";
    private directLineToken = "";
    private watermark = "";
    private isSending = false;

    private getInputRaw(name: keyof IInputs): string {
        const p = (this.context.parameters as unknown as Record<string, { raw?: unknown } | undefined>)[name as string];
        if (!p || p.raw === undefined || p.raw === null) return "";
        return String(p.raw);
    }

    private getErrorMessage(err: unknown): string {
        if (err instanceof Error && err.message) {
            return err.message;
        }

        if (typeof err === "string") {
            return err;
        }

        if (err && typeof err === "object") {
            const anyErr = err as {
                message?: unknown;
                error?: { message?: unknown; innererror?: { message?: unknown } };
                responseText?: unknown;
                statusText?: unknown;
            };

            if (typeof anyErr.message === "string" && anyErr.message.trim().length > 0) {
                return anyErr.message;
            }

            if (typeof anyErr.error?.message === "string" && anyErr.error.message.trim().length > 0) {
                return anyErr.error.message;
            }

            if (typeof anyErr.error?.innererror?.message === "string" && anyErr.error.innererror.message.trim().length > 0) {
                return anyErr.error.innererror.message;
            }

            if (typeof anyErr.responseText === "string" && anyErr.responseText.trim().length > 0) {
                try {
                    const parsed = JSON.parse(anyErr.responseText) as { error?: { message?: string } };
                    if (parsed.error?.message) {
                        return parsed.error.message;
                    }
                } catch {
                    return anyErr.responseText;
                }
            }

            if (typeof anyErr.statusText === "string" && anyErr.statusText.trim().length > 0) {
                return anyErr.statusText;
            }
        }

        return "Unknown error while calling agent.";
    }

    // ── Lifecycle ────────────────────────────────────────────────────────────

    public init(
        context: ComponentFramework.Context<IInputs>,
        _notifyOutputChanged: () => void,
        _state: ComponentFramework.Dictionary,
        container: HTMLDivElement
    ): void {
        this.context = context;
        this.container = container;

        const root = document.createElement("div");
        root.className = "copilot-chat";

        // ── Scrollable message thread ────────────────────────────────────────
        this.threadEl = document.createElement("div");
        this.threadEl.className = "copilot-thread";
        this.threadEl.setAttribute("role", "log");
        this.threadEl.setAttribute("aria-live", "polite");

        // ── Input row ────────────────────────────────────────────────────────
        const inputRow = document.createElement("div");
        inputRow.className = "copilot-input-row";

        this.inputEl = document.createElement("textarea");
        this.inputEl.className = "copilot-input";
        this.inputEl.placeholder = this.getPlaceholder();
        this.inputEl.rows = 1;
        this.inputEl.setAttribute("aria-label", "Chat with agent");
        this.inputEl.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void this.sendMessage();
            }
        });
        this.inputEl.addEventListener("input", () => {
            this.inputEl.style.height = "auto";
            this.inputEl.style.height = Math.min(this.inputEl.scrollHeight, 120) + "px";
        });

        this.sendBtn = document.createElement("button");
        this.sendBtn.className = "copilot-send-btn";
        this.sendBtn.title = "Send (Enter)";
        this.sendBtn.setAttribute("aria-label", "Send message");
        this.sendBtn.innerHTML =
            `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">` +
            `<path d="M1.5 1L15 8L1.5 15V9.75L11 8L1.5 6.25V1Z" fill="currentColor"/>` +
            `</svg>`;
        this.sendBtn.onclick = () => void this.sendMessage();

        inputRow.appendChild(this.inputEl);
        inputRow.appendChild(this.sendBtn);
        root.appendChild(this.threadEl);
        root.appendChild(inputRow);
        this.container.appendChild(root);

        // Show bot greeting locally — no backend call needed
        const config = this.getAgentConfig();
        const greeting = config.agentKey
            ? `Hello, I'm ${config.agentKey}. How can I help?`
            : "Hello, I'm your Copilot agent. How can I help?";
        this.appendAgentMessage({ summary: greeting });
    }

    public updateView(context: ComponentFramework.Context<IInputs>): void {
        this.context = context;
        this.inputEl.placeholder = this.getPlaceholder();
    }

    public getOutputs(): IOutputs { return {}; }

    public destroy(): void { this.threadEl.innerHTML = ""; }

    // ── Send a user-typed message ────────────────────────────────────────────

    private async sendMessage(): Promise<void> {
        const text = this.inputEl.value.trim();
        if (!text || this.isSending) return;
        this.inputEl.value = "";
        this.inputEl.style.height = "auto";
        this.appendUserBubble(text);
        await this.callAgent(text, false);
    }

    // ── Direct Line: call the bot directly from the PCF ──────────────────────

    private async callAgent(userMessage: string, _isInitial: boolean): Promise<void> {
        this.isSending = true;
        this.sendBtn.disabled = true;
        this.inputEl.disabled = true;

        const typingEl = this.appendTypingIndicator();

        try {
            await this.ensureConversation();

            if (userMessage) {
                await this.sendActivity(userMessage);
            }

            const reply = await this.pollForBotReply();

            typingEl.remove();
            this.appendAgentMessage({ summary: reply });

        } catch (err) {
            typingEl.remove();
            const msg = this.getErrorMessage(err);
            this.appendErrorBubble(msg);
        } finally {
            this.isSending = false;
            this.sendBtn.disabled = false;
            this.inputEl.disabled = false;
            this.inputEl.focus();
        }
    }

    /** Start a Direct Line conversation (once per control lifetime). */
    private async ensureConversation(): Promise<void> {
        if (this.conversationId) return;

        const config = this.getAgentConfig();
        const secret = config.directLineSecret;
        if (!secret) {
            throw new Error("Direct Line secret not configured in AgentConfigJson.");
        }

        const res = await fetch(
            "https://directline.botframework.com/v3/directline/conversations",
            { method: "POST", headers: { Authorization: `Bearer ${secret}` } }
        );
        if (!res.ok) throw new Error(`Start conversation failed: ${res.status}`);

        const data = (await res.json()) as { conversationId: string; token: string };
        this.conversationId = data.conversationId;
        this.directLineToken = data.token || secret;
    }

    /** Send a user message via Direct Line. */
    private async sendActivity(text: string): Promise<void> {
        const res = await fetch(
            `https://directline.botframework.com/v3/directline/conversations/${this.conversationId}/activities`,
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${this.directLineToken}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    type: "message",
                    from: { id: "pcf-user" },
                    text,
                    channelData: {
                        recordId: this.getRecordId(),
                        entityLogicalName: this.getEntityLogicalName()
                    }
                })
            }
        );
        if (!res.ok) throw new Error(`Send message failed: ${res.status}`);
    }

    /** Poll Direct Line until the bot replies (up to 2 minutes). */
    private async pollForBotReply(): Promise<string> {
        const maxAttempts = 120;
        const intervalMs = 1000;

        for (let i = 0; i < maxAttempts; i++) {
            await new Promise<void>((resolve) => setTimeout(resolve, intervalMs));

            const qs = this.watermark ? `?watermark=${this.watermark}` : "";
            const res = await fetch(
                `https://directline.botframework.com/v3/directline/conversations/${this.conversationId}/activities${qs}`,
                { headers: { Authorization: `Bearer ${this.directLineToken}` } }
            );
            if (!res.ok) continue;

            const data = (await res.json()) as {
                watermark?: string;
                activities?: DirectLineActivity[];
            };
            if (data.watermark) this.watermark = data.watermark;

            const botMsgs = (data.activities || []).filter(
                (a) => a.type === "message" && a.from?.id !== "pcf-user"
            );

            if (botMsgs.length > 0) {
                return botMsgs[botMsgs.length - 1].text || "[No text in response]";
            }
        }

        throw new Error("Agent did not respond within 2 minutes.");
    }

    // ── DOM builders ─────────────────────────────────────────────────────────

    private appendUserBubble(text: string): void {
        const row = document.createElement("div");
        row.className = "copilot-msg copilot-msg--user";

        const bubble = document.createElement("div");
        bubble.className = "copilot-bubble copilot-bubble--user";
        bubble.textContent = text;

        row.appendChild(bubble);
        this.threadEl.appendChild(row);
        this.scrollToBottom();
    }

    private appendTypingIndicator(): HTMLElement {
        const row = document.createElement("div");
        row.className = "copilot-msg copilot-msg--agent";

        const bubble = document.createElement("div");
        bubble.className = "copilot-bubble copilot-bubble--typing";
        bubble.innerHTML =
            `<span class="copilot-dot"></span>` +
            `<span class="copilot-dot"></span>` +
            `<span class="copilot-dot"></span>`;

        row.appendChild(this.makeAvatar());
        row.appendChild(bubble);
        this.threadEl.appendChild(row);
        this.scrollToBottom();
        return row;
    }

    private appendAgentMessage(data: AgentResponse): void {
        const row = document.createElement("div");
        row.className = "copilot-msg copilot-msg--agent";

        const content = document.createElement("div");
        content.className = "copilot-msg-content";

        // Text bubble with markdown rendering
        if (data.summary) {
            const bubble = document.createElement("div");
            bubble.className = "copilot-bubble copilot-bubble--md";
            bubble.innerHTML = this.markdownToHtml(data.summary);
            content.appendChild(bubble);
        }

        // Adaptive cards inline
        (data.adaptiveCards || []).forEach((card) => {
            content.appendChild(this.renderAdaptiveCard(card.cardJson as ACCard));
        });

        // Suggested actions → quick-reply chips
        if (data.suggestedActions && data.suggestedActions.length > 0) {
            const chips = document.createElement("div");
            chips.className = "copilot-chips";

            data.suggestedActions.forEach((action) => {
                const chip = document.createElement("button");
                chip.className = "copilot-chip";
                chip.textContent = action.label;
                chip.onclick = () => {
                    chips.querySelectorAll<HTMLButtonElement>(".copilot-chip")
                        .forEach(c => { c.disabled = true; });
                    this.appendUserBubble(action.label);
                    void this.callAgent(action.label, false);
                };
                chips.appendChild(chip);
            });

            content.appendChild(chips);
        }

        row.appendChild(this.makeAvatar());
        row.appendChild(content);
        this.threadEl.appendChild(row);
        this.scrollToBottom();
    }

    private appendErrorBubble(message: string): void {
        const row = document.createElement("div");
        row.className = "copilot-msg copilot-msg--agent";

        const bubble = document.createElement("div");
        bubble.className = "copilot-bubble copilot-bubble--error";
        bubble.textContent = `⚠ ${message}`;

        row.appendChild(this.makeAvatar());
        row.appendChild(bubble);
        this.threadEl.appendChild(row);
        this.scrollToBottom();
    }

    private makeAvatar(): HTMLElement {
        const el = document.createElement("div");
        el.className = "copilot-avatar";
        el.textContent = "✦";
        el.setAttribute("aria-hidden", "true");
        return el;
    }

    private scrollToBottom(): void {
        this.threadEl.scrollTop = this.threadEl.scrollHeight;
    }

    // ────────────────────────────────────────────────────────
    //  Adaptive card renderer (subset: TextBlock, FactSet, Image, actions)
    // ────────────────────────────────────────────────────────
    private renderAdaptiveCard(card: ACCard): HTMLElement {
        const wrapper = document.createElement("div");
        wrapper.className = "copilot-card";

        (card.body || []).forEach((el) => {
            wrapper.appendChild(this.renderACElement(el));
        });

        if (card.actions && card.actions.length > 0) {
            const actionsRow = document.createElement("div");
            actionsRow.className = "copilot-card-actions";
            card.actions.forEach((a) => {
                const btn = document.createElement("button");
                const style = (a["style"] as string | undefined) || "default";
                btn.className = "copilot-card-action-btn" + (style === "default" ? " secondary" : "");
                btn.textContent = (a["title"] as string) || "Action";
                if (a["type"] === "Action.OpenUrl") {
                    btn.onclick = () => window.open(a["url"] as string, "_blank");
                }
                actionsRow.appendChild(btn);
            });
            wrapper.appendChild(actionsRow);
        }

        return wrapper;
    }

    private renderACElement(el: ACElement): HTMLElement {
        switch (el["type"]) {
            case "TextBlock": {
                const tag = el["size"] === "Large" || el["size"] === "ExtraLarge" ? "div" : "div";
                const div = document.createElement(tag);
                div.className = el["weight"] === "Bolder" ? "copilot-card-title" : "copilot-card-body";
                div.textContent = (el["text"] as string) || "";
                if (el["wrap"] === false) { div.style.whiteSpace = "nowrap"; div.style.overflow = "hidden"; div.style.textOverflow = "ellipsis"; }
                return div;
            }
            case "FactSet": {
                const fs = document.createElement("div");
                ((el["facts"] as ACElement[]) || []).forEach((fact) => {
                    const row = document.createElement("div");
                    row.className = "copilot-card-fact-row";
                    const title = document.createElement("span");
                    title.className = "copilot-card-fact-title";
                    title.textContent = (fact["title"] as string) || "";
                    const value = document.createElement("span");
                    value.className = "copilot-card-fact-value";
                    value.textContent = (fact["value"] as string) || "";
                    row.appendChild(title);
                    row.appendChild(value);
                    fs.appendChild(row);
                });
                return fs;
            }
            case "Image": {
                const img = document.createElement("img");
                img.src = (el["url"] as string) || "";
                img.alt = (el["altText"] as string) || "";
                img.style.maxWidth = "100%";
                return img;
            }
            case "Container": {
                const c = document.createElement("div");
                ((el["items"] as ACElement[]) || []).forEach(i => c.appendChild(this.renderACElement(i)));
                return c;
            }
            case "ColumnSet": {
                const cs = document.createElement("div");
                cs.style.display = "flex"; cs.style.gap = "8px";
                ((el["columns"] as ACElement[]) || []).forEach((col) => {
                    const colDiv = document.createElement("div");
                    colDiv.style.flex = "1";
                    ((col["items"] as ACElement[]) || []).forEach(i => colDiv.appendChild(this.renderACElement(i)));
                    cs.appendChild(colDiv);
                });
                return cs;
            }
            default: {
                // Fallback: compact JSON
                const pre = document.createElement("pre");
                pre.style.cssText = "font-size:11px;background:#f3f2f1;padding:6px;overflow:auto;max-height:160px;margin:0;border-radius:2px;";
                pre.textContent = JSON.stringify(el, null, 2);
                return pre;
            }
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private getRecordId(): string | null {
        const page = this.context as ComponentFramework.Context<IInputs> & { page?: { entityId?: string } };
        return page.page?.entityId || this.getInputRaw("FallbackRecordId") || null;
    }

    private getEntityLogicalName(): string {
        const page = this.context as ComponentFramework.Context<IInputs> & { page?: { entityTypeName?: string } };
        return page.page?.entityTypeName || "";
    }

    private getPlaceholder(): string {
        return this.getInputRaw("PlaceholderText") || "Ask a question about this record...";
    }

    private getAgentConfig(): AgentConfig {
        const json = this.getInputRaw("AgentConfigJson");
        if (!json) return {};
        try { return JSON.parse(json) as AgentConfig; }
        catch { return {}; }
    }

    // ── Markdown → HTML (safe) ────────────────────────────────────────────

    private markdownToHtml(md: string): string {
        // 1. Escape HTML to prevent XSS
        const esc = md
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");

        // 2. Process line-by-line
        const lines = esc.split("\n");
        const out: string[] = [];
        let inList = false;

        for (const raw of lines) {
            const line = raw.trimEnd();

            // Horizontal rule
            if (/^-{3,}$/.test(line.trim()) || /^\*{3,}$/.test(line.trim())) {
                if (inList) { out.push("</ul>"); inList = false; }
                out.push("<hr/>");
                continue;
            }

            // Headers
            const hMatch = line.match(/^(#{1,4})\s+(.*)/);
            if (hMatch) {
                if (inList) { out.push("</ul>"); inList = false; }
                const level = hMatch[1].length;
                out.push(`<h${level}>${this.inlineMarkdown(hMatch[2])}</h${level}>`);
                continue;
            }

            // Unordered list item
            const liMatch = line.match(/^\s*[-*]\s+(.*)/);
            if (liMatch) {
                if (!inList) { out.push("<ul>"); inList = true; }
                out.push(`<li>${this.inlineMarkdown(liMatch[1])}</li>`);
                continue;
            }

            // Close open list if line is not a list item
            if (inList) { out.push("</ul>"); inList = false; }

            // Blank line → skip (spacing handled by CSS)
            if (line.trim() === "") {
                continue;
            }

            // Regular paragraph
            out.push(`<p>${this.inlineMarkdown(line)}</p>`);
        }

        if (inList) out.push("</ul>");
        return out.join("");
    }

    private inlineMarkdown(text: string): string {
        return text
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")  // bold
            .replace(/\*(.+?)\*/g, "<em>$1</em>")              // italic
            .replace(/`(.+?)`/g, "<code>$1</code>");           // inline code
    }
}
