export const AI_CONFIG = {
  import: {
    maxFileSize: 10 * 1024 * 1024, // 10MB
    supportedExtensions: ['.xlsx', '.xls', '.csv', '.pdf', '.jpg', '.jpeg', '.png'],
    maxPhotos: 10 // pages of one program; also set in the smart-import function
  },

  philosophy: {
    analysisThreshold: 10, // analyze every N programs
    estimatedCostPerAnalysis: 0.03 // USD
  }
}
