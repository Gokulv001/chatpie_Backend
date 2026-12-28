const multer = require("multer")
const path = require("path")
const fs = require("fs")
const sharp = require("sharp")

const storage = multer.memoryStorage()

const upload = multer({ storage })

const processImage = async (req, res, next) => {

  try {

    const type = req.uploadType || "products"
    const uploadDir = path.join(__dirname, `../uploads/${type}`)

    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true })
    }

    const files = req.files || (req.file ? [req.file] : [])

    if (files.length === 0) return next()

    const processedFiles = []

    for (const file of files) {

      const name = (req.body.name || "file")
        .toLowerCase()
        .replace(/\s+/g, "-")
        .replace(/[^a-z0-9-]/g, "")

      const random = Math.floor(100000 + Math.random() * 900000)

      const filename = `${name}-${random}.webp`
      const filepath = path.join(uploadDir, filename)

      await sharp(file.buffer)
        .resize(800)
        .webp({ quality: 70 })
        .toFile(filepath)

      processedFiles.push({
        filename,
        path: filepath
      })
    }

    // return correct structure
    if (req.file) {
      req.file.filename = processedFiles[0].filename
      req.file.path = processedFiles[0].path
    }

    if (req.files) {
      req.files = processedFiles
    }

    next()

  } catch (err) {
    next(err)
  }
}

module.exports = { upload, processImage }