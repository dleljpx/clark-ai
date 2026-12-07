import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, Download01Icon, Menu01Icon, Upload01Icon } from "@hugeicons/core-free-icons";
import { useState, useEffect, useRef } from "react";
import { useParams } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useIsMobile } from "@/hooks/use-mobile";
import ChatSidebar from "@/components/chat/chat-sidebar";
import ChatMessages from "@/components/chat/chat-messages";
import ChatInput, { type ChatMode } from "@/components/chat/chat-input";
import ThemeDialog, { type InterfaceMode } from "@/components/chat/theme-dialog";
import OnboardingDialog from "@/components/chat/onboarding-dialog";
import SystemInstructionsDialog from "@/components/chat/system-instructions-dialog";
import { Button } from "@/components/ui/button";
import clarkLogo from "@/components/chat/clark-logo.svg";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import type { Conversation, ConversationWithMessages, Message } from "@shared/schema";

function getErrorCode(error: unknown, fallback: string) {
  if (error instanceof Error) {
    const match = error.message.match(/"error"\s*:\s*"([A-Z][A-Z0-9_]+)"/);
    if (match) return match[1];
  }
  return fallback;
}

export default function ChatPage() {
  const { conversationId } = useParams();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(() => localStorage.getItem("clark-tutorial-complete") !== "true");
  const [displayName, setDisplayName] = useState(() => localStorage.getItem("clark-user-name") || "User");
  const [generationConversationId, setGenerationConversationId] = useState(conversationId);
  const [chatMode, setChatMode] = useState<ChatMode>(() => localStorage.getItem("clark-chat-mode") === "chat" ? "chat" : "work");
  const [interfaceMode, setInterfaceMode] = useState<InterfaceMode>(() => {
    const savedMode = localStorage.getItem("clark-interface-mode");
    return savedMode === "plain" || savedMode === "drawing" ? savedMode : "default";
  });
  const sidebarRef = useRef<HTMLDivElement>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const isMobile = useIsMobile();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  useEffect(() => {
    setGenerationConversationId(conversationId);
  }, [conversationId]);

  // Fetch conversations list
  const { data: conversations = [] } = useQuery<Conversation[]>({
    queryKey: ["/api/conversations"],
  });

  // Fetch current conversation with messages
  const { data: currentConversation, isLoading: isLoadingConversation } = useQuery<ConversationWithMessages>({
    queryKey: ["/api/conversations", conversationId],
    enabled: !!conversationId,
  });

  // Create new conversation mutation
  const createConversationMutation = useMutation({
    mutationFn: async (title?: string) => {
      const response = await apiRequest("POST", "/api/conversations", { title });
      return response.json();
    },
    onSuccess: (newConversation: Conversation) => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      window.location.href = `/chat/${newConversation.id}`;
    },
    onError: () => {
      toast({
        title: "Error",
        description: "There was an error [CONVERSATION_CREATE_FAILED].",
        variant: "destructive",
      });
    },
  });

  // Delete conversation mutation
  const deleteConversationMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/conversations/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      if (conversationId) {
        window.location.href = "/";
      }
    },
    onError: () => {
      toast({
        title: "Error",
        description: "There was an error [CONVERSATION_DELETE_FAILED].",
        variant: "destructive",
      });
    },
  });

  const clearConversationMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/conversations/${id}/messages`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations", conversationId] });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "There was an error [CONVERSATION_CLEAR_FAILED].",
        variant: "destructive",
      });
    },
  });

  // Send message mutation
  const sendMessageMutation = useMutation({
    mutationFn: async ({ conversationId, content, imageData, mode, userName }: { conversationId: string; content: string; imageData?: { base64: string; mimeType: string }; mode: ChatMode; userName: string }) => {
      const payload: any = { content, mode, userName };
      if (imageData) {
        payload.imageBase64 = imageData.base64;
        payload.imageMimeType = imageData.mimeType;
      }
      const response = await apiRequest("POST", `/api/conversations/${conversationId}/messages`, payload);
      return response.json();
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations", variables.conversationId] });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
    },
    onError: (error: unknown, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations", variables.conversationId] });
      toast({
        title: "Error",
        description: `There was an error [${getErrorCode(error, "CHAT_SEND_FAILED")}].`,
        variant: "destructive",
      });
    },
  });

  const { data: generationStatus } = useQuery<{ thinkingHarder: boolean }>({
    queryKey: ["/api/conversations", generationConversationId, "generation-status"],
    enabled: !!generationConversationId && sendMessageMutation.isPending,
    refetchInterval: sendMessageMutation.isPending ? 500 : false,
    staleTime: 0,
  });

  const handleMessageFeedback = (
    messageId: string,
    targetConversationId: string,
    role: "user" | "assistant",
    feedback: "liked" | "disliked" | "cleared"
  ) => {
    void apiRequest("POST", "/api/admin/feedback", {
      messageId,
      conversationId: targetConversationId,
      role,
      feedback,
    }).catch((error) => console.error("[MESSAGE_FEEDBACK_LOG_FAILED]", error));
  };

  const handleNewChat = () => {
    createConversationMutation.mutate("");
  };

  const handleOnboardingComplete = (name: string) => {
    localStorage.setItem("clark-user-name", name);
    localStorage.setItem("clark-tutorial-complete", "true");
    setDisplayName(name);
    setTutorialOpen(false);
  };

  const handleDeleteConversation = (id: string) => {
    deleteConversationMutation.mutate(id);
  };

  const handleImportChat = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const imported = JSON.parse(await file.text()) as {
        title?: string;
        messages?: Array<{ role?: string; content?: string }>;
      };
      if (!Array.isArray(imported.messages)) throw new Error("Invalid chat export");

      const createResponse = await apiRequest("POST", "/api/conversations", {
        title: typeof imported.title === "string" ? imported.title : "Imported Conversation",
      });
      const newConversation = await createResponse.json() as Conversation;

      await apiRequest("POST", `/api/conversations/${newConversation.id}/import`, {
        title: typeof imported.title === "string" ? imported.title : undefined,
        messages: imported.messages,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations", newConversation.id] });
      toast({ title: "Chat imported", description: "A new chat was created from the saved messages." });
      window.location.href = `/chat/${newConversation.id}`;
    } catch (error) {
      console.error("[CHAT_IMPORT_FAILED]", error);
      toast({
        title: "Error",
        description: "There was an error [CHAT_IMPORT_FAILED].",
        variant: "destructive",
      });
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (!conversationId) return;
    try {
      await apiRequest("DELETE", `/api/conversations/${conversationId}/messages/${messageId}`);
      queryClient.invalidateQueries({ queryKey: ["/api/conversations", conversationId] });
    } catch (error) {
      console.error("[MESSAGE_DELETE_FAILED]", error);
      toast({
        title: "Error",
        description: "There was an error [MESSAGE_DELETE_FAILED].",
        variant: "destructive",
      });
    }
  };

  const handleSendMessage = async (content: string, imageData?: { base64: string; mimeType: string }, mode: ChatMode = chatMode) => {
    if (!conversationId) {
      let newConversation: Conversation;
      try {
        const response = await apiRequest("POST", "/api/conversations", { title: "New Conversation" });
        newConversation = await response.json();
        setGenerationConversationId(newConversation.id);
      } catch {
        toast({
          title: "Error",
          description: "There was an error [CONVERSATION_CREATE_FAILED].",
          variant: "destructive",
        });
        return;
      }

      try {
        await sendMessageMutation.mutateAsync({ conversationId: newConversation.id, content, imageData, mode, userName: displayName });
      } catch {
        // The server may have saved the message even if AI generation failed.
      }
      window.location.href = `/chat/${newConversation.id}`;
      return;
    }

    sendMessageMutation.mutate({ conversationId, content, imageData, mode, userName: displayName });
  };

  const handleModeChange = (mode: ChatMode) => {
    setChatMode(mode);
    localStorage.setItem("clark-chat-mode", mode);
  };

  const handleInterfaceModeChange = (mode: InterfaceMode) => {
    setInterfaceMode(mode);
    localStorage.setItem("clark-interface-mode", mode);
  };

  const handleClearChat = () => {
    if (conversationId) {
      clearConversationMutation.mutate(conversationId);
    }
  };

  const handleExportChat = () => {
    if (currentConversation) {
      const chatData = {
        title: currentConversation.title,
        messages: currentConversation.messages.map(msg => ({
          role: msg.role,
          content: msg.content,
          timestamp: msg.createdAt,
        })),
      };
      
      const blob = new Blob([JSON.stringify(chatData, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${currentConversation.title.replace(/[^a-z0-9]/gi, "_")}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  // Close sidebar on mobile when conversation changes
  useEffect(() => {
    if (isMobile) {
      setSidebarOpen(false);
    }
  }, [conversationId, isMobile]);

  // Add keyboard shortcut for new chat (Ctrl+Alt+C)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.altKey && event.key === 'c' && !event.shiftKey) {
        event.preventDefault();
        handleNewChat();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const messages = currentConversation?.messages || [];

  useEffect(() => {
    if (sidebarRef.current) sidebarRef.current.inert = interfaceMode === "plain";
  }, [interfaceMode]);

  return (
    <div className={`flex h-screen overflow-hidden bg-background ${interfaceMode === "plain" ? "plain-mode" : ""} ${interfaceMode === "drawing" ? "drawing-mode" : ""}`}>
      {/* Sidebar */}
      <div className={`
        shrink-0 overflow-hidden bg-sidebar text-sidebar-foreground flex flex-col transition-all duration-300 ease-in-out
        ${interfaceMode === "plain"
          ? "w-0 -translate-x-4 opacity-0 pointer-events-none"
          : isMobile
            ? sidebarOpen
              ? "w-80 translate-x-0 opacity-100"
              : "w-80 -translate-x-full opacity-100"
            : "w-80 translate-x-0 opacity-100"}
        ${isMobile ? "fixed z-30 h-full" : "relative"}
      `} ref={sidebarRef} aria-hidden={interfaceMode === "plain"} style={{ backgroundColor: "var(--sidebar)" }}>
        <ChatSidebar
          conversations={conversations}
          currentConversationId={conversationId}
          onNewChat={handleNewChat}
          onDeleteConversation={handleDeleteConversation}
          onCloseSidebar={() => setSidebarOpen(false)}
          isCreatingConversation={createConversationMutation.isPending}
          isMobile={isMobile}
          displayName={displayName}
          onReplayTutorial={() => setTutorialOpen(true)}
          interfaceMode={interfaceMode}
          onInterfaceModeChange={handleInterfaceModeChange}
          showSettings={interfaceMode !== "plain"}
        />
      </div>

      {/* Mobile overlay */}
      {interfaceMode !== "plain" && isMobile && sidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-20"
          onClick={() => setSidebarOpen(false)}
          data-testid="sidebar-overlay"
        />
      )}

      {/* Main chat area */}
      <div className="flex-1 flex flex-col">
        {/* Header */}
        {interfaceMode !== "plain" && <div className="p-4 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            {isMobile && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSidebarOpen(true)}
                data-testid="button-open-sidebar"
              >
                <HugeiconsIcon icon={Menu01Icon} className="h-4 w-4" />
              </Button>
            )}
            
            <div className="flex items-center space-x-2">
              <img src={clarkLogo} alt="CLARK" className="h-8 w-8 object-contain" />
              <div>
                <h2 className="font-semibold text-foreground">LARK</h2>
              </div>
            </div>
          </div>
          
          <div className="flex items-center space-x-2">
            <div className="flex items-center space-x-2" data-tour="chat-actions">
              <input
                ref={importFileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportChat}
                data-testid="input-import-chat"
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => importFileRef.current?.click()}
                title="Import Chat"
                data-testid="button-import-chat"
              >
                <HugeiconsIcon icon={Upload01Icon} className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleExportChat}
                disabled={!conversationId || messages.length === 0}
                title="Export Chat"
                data-testid="button-export-chat"
              >
                <HugeiconsIcon icon={Download01Icon} className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleClearChat}
                disabled={!conversationId || messages.length === 0 || clearConversationMutation.isPending}
                title="Delete All Messages"
                data-testid="button-clear-chat"
              >
                <HugeiconsIcon icon={Delete02Icon} className="h-4 w-4" />
              </Button>
            </div>
            <SystemInstructionsDialog conversationId={conversationId} />
          </div>
        </div>}

        {/* Messages */}
        <ChatMessages
          messages={messages}
          isLoading={isLoadingConversation}
          isGenerating={sendMessageMutation.isPending}
          isThinkingHarder={chatMode === "chat" && generationStatus?.thinkingHarder === true}
          conversationTitle={currentConversation?.title}
          onMessageFeedback={handleMessageFeedback}
          onDeleteMessage={handleDeleteMessage}
        />

        {/* Input */}
        <ChatInput
          onSendMessage={handleSendMessage}
          mode={chatMode}
          onModeChange={handleModeChange}
          disabled={sendMessageMutation.isPending}
          isGenerating={sendMessageMutation.isPending}
          interfaceMode={interfaceMode}
        />
      </div>

      {interfaceMode === "plain" && (
        <div className="fixed bottom-4 left-4 z-40">
          <ThemeDialog
            onReplayTutorial={() => setTutorialOpen(true)}
            interfaceMode={interfaceMode}
            onInterfaceModeChange={handleInterfaceModeChange}
          />
        </div>
      )}

      <OnboardingDialog
        open={tutorialOpen}
        initialName={displayName === "User" ? "" : displayName}
        isMobile={isMobile}
        onMobileSidebarChange={setSidebarOpen}
        onOpenChange={setTutorialOpen}
        onComplete={handleOnboardingComplete}
      />
    </div>
  );
}
