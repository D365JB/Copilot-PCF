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
    invokeApiName?: string;
    actionApiName?: string;
    scenario?: string;
}

interface ExecuteCapableWebApi {
    execute: (request: unknown) => Promise<{ json: () => Promise<unknown> }>;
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
    private isSending = false;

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

        // Auto-start: analyze the current record context
        void this.callAgent("", true);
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

    // ── Call the Dataverse Custom API ────────────────────────────────────────

    private async callAgent(userMessage: string, isInitial: boolean): Promise<void> {
        this.isSending = true;
        this.sendBtn.disabled = true;
        this.inputEl.disabled = true;

        const typingEl = this.appendTypingIndicator();

        try {
            const recordId = this.getRecordId();
            if (!recordId) throw new Error("No record ID found in the page context.");

            const config = this.getAgentConfig();
            const operationName =
                this.context.parameters.InvokeApiName.raw ||
                config.invokeApiName ||
                "new_InvokeAgent";

            const request = {
                RecordId:          recordId,
                EntityLogicalName: this.getEntityLogicalName(),
                AgentKey:          config.agentKey || "",
                Scenario:          config.scenario || (isInitial ? "context-summary" : "chat"),
                Locale:            this.context.userSettings.languageId.toString(),
                AgentConfigJson:   this.context.parameters.AgentConfigJson.raw || "",
                UserMessage:       userMessage,
                ConversationId:    this.conversationId,
                getMetadata: () => ({
                    boundParameter: null,
                    operationType:  0,
                    operationName,
                    parameterTypes: {
                        RecordId:          { typeName: "Edm.String", structuralProperty: 1 },
                        EntityLogicalName: { typeName: "Edm.String", structuralProperty: 1 },
                        AgentKey:          { typeName: "Edm.String", structuralProperty: 1 },
                        Scenario:          { typeName: "Edm.String", structuralProperty: 1 },
                        Locale:            { typeName: "Edm.String", structuralProperty: 1 },
                        AgentConfigJson:   { typeName: "Edm.String", structuralProperty: 1 },
                        UserMessage:       { typeName: "Edm.String", structuralProperty: 1 },
                        ConversationId:    { typeName: "Edm.String", structuralProperty: 1 }
                    }
                })
            };

            const api      = this.context.webAPI as unknown as ExecuteCapableWebApi;
            const response = await api.execute(request);
            const body     = (await response.json()) as AgentResponse & { ResultJson?: string; ConversationId?: string };

            // ConversationId may arrive at the top-level output param OR inside ResultJson
            if (body.ConversationId) this.conversationId = body.ConversationId;

            const model: AgentResponse = body.ResultJson
                ? (JSON.parse(body.ResultJson) as AgentResponse)
                : body;

            if (model.conversationId) this.conversationId = model.conversationId;

            typingEl.remove();
            this.appendAgentMessage(model);

        } catch (err) {
            typingEl.remove();
            const msg = err instanceof Error ? err.message : String(err);
            this.appendErrorBubble(msg);
        } finally {
            this.isSending = false;
            this.sendBtn.disabled = false;
            this.inputEl.disabled = false;
            this.inputEl.focus();
        }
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

        // Text bubble
        if (data.summary) {
            const bubble = document.createElement("div");
            bubble.className = "copilot-bubble";
            bubble.textContent = data.summary;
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
        return page.page?.entityId || this.context.parameters.FallbackRecordId.raw || null;
    }

    private getEntityLogicalName(): string {
        const page = this.context as ComponentFramework.Context<IInputs> & { page?: { entityTypeName?: string } };
        return page.page?.entityTypeName || "";
    }

    private getPlaceholder(): string {
        return this.context?.parameters?.PlaceholderText?.raw || "Ask a question about this record…";
    }

    private getAgentConfig(): AgentConfig {
        const json = this.context.parameters.AgentConfigJson.raw;
        if (!json) return {};
        try { return JSON.parse(json) as AgentConfig; }
        catch { return {}; }
    }
}
