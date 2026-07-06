/* Клиент чат-API: сессии, история, отправка сообщений с выбором модели. */
import { api } from '@/lib/auth'

export interface ChatModel { id: string; label: string }
export interface ChatSummary { id: number; model: string; title: string; updated_at: number; created_at: number }
export interface ChatMessage {
  id?: number
  role: 'user' | 'assistant' | 'system'
  content: string
  images?: string | null
  tokens?: number | null
  cost_stars?: number | null
  created_at?: number
}

export const chatModels = () => api<{ models: ChatModel[]; default: string }>('/chat/models')
export const chatList = () => api<{ chats: ChatSummary[] }>('/chat/list')
export const chatCreate = (model: string) => api<{ chat: ChatSummary }>('/chat', { method: 'POST', body: JSON.stringify({ model }) })
export const chatGet = (id: number) => api<{ chat: { id: number; model: string; title: string }; messages: ChatMessage[] }>(`/chat/${id}`)
export const chatSend = (id: number, content: string, images: string[], model?: string) =>
  api<{ message: ChatMessage; balance: number; cost: number }>(`/chat/${id}/message`, { method: 'POST', body: JSON.stringify({ content, images, model }) })
export const chatRename = (id: number, title: string) => api<{ chat: ChatSummary }>(`/chat/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) })
export const chatSetModel = (id: number, model: string) => api<{ chat: ChatSummary }>(`/chat/${id}`, { method: 'PATCH', body: JSON.stringify({ model }) })
export const chatDelete = (id: number) => api<{ ok: true }>(`/chat/${id}`, { method: 'DELETE' })
