import request from '@/utils/request'

/** 曲库列表 */
export function karaokeSongs(keyword = '', page = 1, pageSize = 20) {
  return request({
    url: '/karaoke/songs',
    method: 'get',
    params: { keyword, page, page_size: pageSize },
  })
}

/** 歌曲详情 */
export function karaokeSongDetail(id: number) {
  return request({
    url: `/karaoke/songs/${id}`,
    method: 'get',
  })
}

/** 新增歌曲（管理员） */
export function karaokeCreateSong(formData: FormData) {
  return request({
    url: '/karaoke/songs',
    method: 'post',
    data: formData,
    headers: { 'Content-Type': 'multipart/form-data' },
  })
}

/** 替换歌词 */
export function karaokeUpdateLyrics(id: number, formData: FormData) {
  return request({
    url: `/karaoke/songs/${id}/lyrics`,
    method: 'post',
    data: formData,
    headers: { 'Content-Type': 'multipart/form-data' },
  })
}

/** 下架歌曲 */
export function karaokeDeleteSong(id: number) {
  return request({
    url: `/karaoke/songs/${id}`,
    method: 'delete',
  })
}

/** 在线曲库搜索（管理员） */
export function karaokeOnlineSongs(keyword = '', page = 1, pageSize = 20) {
  return request({
    url: '/karaoke/online/songs',
    method: 'get',
    params: { keyword, page, page_size: pageSize },
  })
}

/** 导入在线歌曲到本地曲库（管理员） */
export function karaokeImportOnline(key: string) {
  return request({
    url: '/karaoke/online/import',
    method: 'post',
    data: { key },
  })
}
