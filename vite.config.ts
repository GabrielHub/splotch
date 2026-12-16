import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            { name: 'webgl', test: /node_modules[\\/]three[\\/]build[\\/]three\.module/ },
            { name: 'geometry', test: /node_modules[\\/]three[\\/]build[\\/]three\.core/ },
          ],
        },
      },
    },
  },
})
