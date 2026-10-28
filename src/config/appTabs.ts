import type { AppTabKey } from '@/types/appShell'

export interface AppTabDef {
  key: AppTabKey
  label: string
  paths: string[]
}

export const APP_TABS: AppTabDef[] = [
  {
    key: 'messages',
    label: '消息',
    paths: ['M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z']
  },
  {
    key: 'members',
    label: '成员',
    paths: [
      'M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2',
      'M9 11a4 4 0 100-8 4 4 0 000 8z',
      'M23 21v-2a4 4 0 00-3-3.87',
      'M16 3.13a4 4 0 010 7.75'
    ]
  },
  {
    key: 'me',
    label: '我的',
    paths: [
      'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2',
      'M12 11a4 4 0 100-8 4 4 0 000 8z'
    ]
  }
]
