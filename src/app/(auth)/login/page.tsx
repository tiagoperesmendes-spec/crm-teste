"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, Mail, ArrowRight, User } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"login" | "register" | "recover">("login");

  // Campos de Iniciar Sessão (sem credenciais pré-preenchidas)
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Campos de Criar Conta (role atribuída no servidor como 'viewer' pelo trigger da BD)
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [showRegPassword, setShowRegPassword] = useState(false);

  // Campos de Recuperar (fluxo seguro com token único por email via Supabase Auth)
  const [recoverEmail, setRecoverEmail] = useState("");

  // Estados de Operação
  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setStatusMessage(null);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim().toLowerCase(),
        password: loginPassword,
      });

      if (error) {
        setStatusMessage({
          text:
            error.status === 429
              ? "Demasiadas tentativas falhadas. Aguarda alguns momentos."
              : "Email ou palavra-passe incorretos.",
          type: "error",
        });
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setStatusMessage({
        text: "Não foi possível iniciar sessão. Verifica a tua ligação.",
        type: "error",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setStatusMessage(null);

    if (regPassword.length < 8) {
      setStatusMessage({
        text: "A palavra-passe deve ter pelo menos 8 caracteres.",
        type: "error",
      });
      setIsLoading(false);
      return;
    }

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signUp({
        email: regEmail.trim().toLowerCase(),
        password: regPassword,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          data: {
            full_name: regName.trim(),
          },
        },
      });

      if (error) {
        setStatusMessage({
          text: "Não foi possível criar a conta. Verifica os dados inseridos.",
          type: "error",
        });
        return;
      }

      setStatusMessage({
        text: "Conta criada com perfil inicial de consulta. Confirma o teu email e pede à Direção para atribuir permissões.",
        type: "success",
      });
      setActiveTab("login");
    } catch {
      setStatusMessage({
        text: "Erro ao comunicar com o servidor de autenticação.",
        type: "error",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleRecoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setStatusMessage(null);

    try {
      const supabase = createClient();
      await supabase.auth.resetPasswordForEmail(recoverEmail.trim().toLowerCase(), {
        redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
      });

      // Resposta genérica para evitar enumeração de emails
      setStatusMessage({
        text: "Se o email existir no sistema, receberás um link de recuperação válido por tempo limitado.",
        type: "success",
      });
    } catch {
      setStatusMessage({
        text: "Não foi possível processar o pedido de recuperação.",
        type: "error",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#EDE6DE] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl border border-[#E4DDD3] shadow-card p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="flex justify-center pb-1">
            <img
              src="/logo-modo.png"
              alt="MODO Agência de Comunicação"
              className="h-12 max-w-[210px] object-contain mx-auto mix-blend-multiply"
            />
          </div>
          <p className="text-xs font-normal text-[#6B6B6B]">CRM &amp; Plataforma de Gestão de Imprensa</p>
        </div>

        <div className="flex p-1 bg-[#F6F2EC] rounded-xl text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setActiveTab("login");
              setStatusMessage(null);
            }}
            className={`flex-1 py-2 rounded-lg transition-all ${
              activeTab === "login"
                ? "bg-white text-[#1A1A1A] shadow-xs"
                : "text-[#6B6B6B] hover:text-[#1A1A1A]"
            }`}
          >
            Iniciar Sessão
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("register");
              setStatusMessage(null);
            }}
            className={`flex-1 py-2 rounded-lg transition-all ${
              activeTab === "register"
                ? "bg-white text-[#1A1A1A] shadow-xs"
                : "text-[#6B6B6B] hover:text-[#1A1A1A]"
            }`}
          >
            Criar Conta
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("recover");
              setStatusMessage(null);
            }}
            className={`flex-1 py-2 rounded-lg transition-all ${
              activeTab === "recover"
                ? "bg-white text-[#1A1A1A] shadow-xs"
                : "text-[#6B6B6B] hover:text-[#1A1A1A]"
            }`}
          >
            Recuperar
          </button>
        </div>

        {statusMessage && (
          <div
            className={`p-3 rounded-xl text-xs font-medium leading-relaxed ${
              statusMessage.type === "success"
                ? "bg-[#DDEBDD] border border-[#DFE7D6] text-[#2F6B3A]"
                : "bg-[#F6D9D5] border border-[#F1D9CE] text-[#A3281E]"
            }`}
          >
            {statusMessage.text}
          </div>
        )}

        {activeTab === "login" && (
          <form onSubmit={handleLoginSubmit} className="space-y-4 fade-in">
            <div>
              <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Email Institucional *</label>
              <div className="relative">
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="nome@organizacao.pt"
                  className="crm-input pl-9 pr-3 py-2.5 text-xs w-full"
                />
                <Mail className="w-4 h-4 text-[#6B6B6B] absolute left-3 top-3" />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-[#1A1A1A]">Palavra-passe *</label>
                <button
                  type="button"
                  onClick={() => setActiveTab("recover")}
                  className="text-[11px] font-medium text-[#6C1C37] hover:underline"
                >
                  Esqueceu-se da palavra-passe?
                </button>
              </div>
              <div className="relative">
                <input
                  type={showLoginPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Inserir palavra-passe"
                  className="crm-input pl-9 pr-10 py-2.5 text-xs w-full"
                />
                <Lock className="w-4 h-4 text-[#6B6B6B] absolute left-3 top-3" />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword(!showLoginPassword)}
                  className="absolute right-3 top-2.5 text-[#6B6B6B] hover:text-[#1A1A1A] p-1"
                  title="Alternar visibilidade"
                >
                  {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full btn-primary py-2.5 text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <span>{isLoading ? "A verificar credenciais..." : "Entrar no Gabinete"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {activeTab === "register" && (
          <form onSubmit={handleRegisterSubmit} className="space-y-4 fade-in">
            <div>
              <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Nome Completo *</label>
              <div className="relative">
                <input
                  type="text"
                  required
                  placeholder="Nome e apelido"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  className="crm-input pl-9 pr-3 py-2.5 text-xs w-full"
                />
                <User className="w-4 h-4 text-[#6B6B6B] absolute left-3 top-3" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Email Institucional *</label>
              <div className="relative">
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="nome@organizacao.pt"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="crm-input pl-9 pr-3 py-2.5 text-xs w-full"
                />
                <Mail className="w-4 h-4 text-[#6B6B6B] absolute left-3 top-3" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Palavra-passe (mín. 8 caracteres) *</label>
              <div className="relative">
                <input
                  type={showRegPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Definir palavra-passe segura"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="crm-input pl-9 pr-10 py-2.5 text-xs w-full"
                />
                <Lock className="w-4 h-4 text-[#6B6B6B] absolute left-3 top-3" />
                <button
                  type="button"
                  onClick={() => setShowRegPassword(!showRegPassword)}
                  className="absolute right-3 top-2.5 text-[#6B6B6B] hover:text-[#1A1A1A] p-1"
                >
                  {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full btn-primary py-2.5 text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <span>{isLoading ? "A registar conta..." : "Criar Conta"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {activeTab === "recover" && (
          <form onSubmit={handleRecoverSubmit} className="space-y-4 fade-in">
            <div>
              <h3 className="text-xs font-semibold text-[#1A1A1A] font-title">Recuperação de Acesso</h3>
              <p className="text-[11px] text-[#6B6B6B] mt-0.5">
                Insere o teu email institucional para receberes um link único e temporário de redefinição.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Email da Conta *</label>
              <div className="relative">
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={recoverEmail}
                  onChange={(e) => setRecoverEmail(e.target.value)}
                  placeholder="nome@organizacao.pt"
                  className="crm-input pl-9 pr-3 py-2.5 text-xs w-full"
                />
                <Mail className="w-4 h-4 text-[#6B6B6B] absolute left-3 top-3" />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full btn-primary py-2.5 text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <span>{isLoading ? "A enviar link..." : "Enviar Link de Recuperação"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
