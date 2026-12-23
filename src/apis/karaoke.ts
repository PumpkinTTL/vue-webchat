import request from '@/utils/request'

export interface KaraokeSongQuery {
  keyword?: string
  category?: string
  cursor?: number | null
  pageSize?: number
}

/** 麦唱歌库列表（游标分页） */
export function karaokeSongs(query: KaraokeSongQuery = {}) {
  return request({
    url: '/karaoke/songs',
    method: 'get',
    params: {
      keyword: query.keyword || '',
      category: query.category || '',
      cursor: query.cursor || '',
      limit: query.pageSize || 20,
    },
  })
}

/** 歌曲详情 */
export function karaokeSongDetail(id: number) {
  return request({
    url: `/karaoke/songs/${id}`,
    method: 'get',
  })
}
