import { createContext, useContext } from 'react'
import type { User } from './api'

export const UserContext = createContext<User | null>(null)

export function useUser(): User {
  const user = useContext(UserContext)
  if (!user) throw new Error('useUser вызван вне UserContext')
  return user
}
