import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import { AntDesignVueResolver } from 'unplugin-vue-components/resolvers';
import ElementPlus from 'unplugin-element-plus/vite'
import path from 'path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    AutoImport({
      resolvers: [ElementPlusResolver()],
      imports: [
        'vue',
        'vue-router',
        'pinia'
      ],
      dts: true
    }),
    Components({
      resolvers: [
        // 配置Element Plus采用saas样式配色系统
        ElementPlusResolver({ importStyle: 'sass' }),
        AntDesignVueResolver({
          importStyle: false, // css in js
        }),
      ],
    }),
    ElementPlus({
      useSource: true
    })
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src')
    }
  },
  css: {
    preprocessorOptions: {
      scss: {
        // 自动导入定制化样式文件进行样式覆盖
        additionalData: `
          @use "@/styles/variables.scss" as *;
        `,
      }
    }
  },
  server: {
    host: '0.0.0.0', // 允许局域网访问
    port: 18310,
    proxy: {
      '/api': {
        target: 'http://localhost:18710',
        changeOrigin: true
        // 不要 rewrite，保留 /api 前缀
      },
      '/ws': {
        target: 'http://localhost:2346',
        ws: true,
        changeOrigin: true
      },
      // K歌伴奏/歌词等本地静态资源（与生产 /storage 行为一致）
      '/storage': {
        target: 'http://localhost:18710',
        changeOrigin: true
      },
      '/karaoke-assets': {
        target: 'https://sing.bitlesu.com',
        changeOrigin: true,
        rewrite: (requestPath) => requestPath.replace(/^\/karaoke-assets/, '/static/accompaniments')
      }
    }
  }
})
