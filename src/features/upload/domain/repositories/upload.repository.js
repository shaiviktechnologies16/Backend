export class UploadRepository {
  async create() {
    throw new Error("UploadRepository.create() must be implemented.");
  }

  async findById() {
    throw new Error("UploadRepository.findById() must be implemented.");
  }

  async update() {
    throw new Error("UploadRepository.update() must be implemented.");
  }

  async findByPurpose() {
    throw new Error("UploadRepository.findByPurpose() must be implemented.");
  }

  async nextImageSerial() {
    throw new Error("UploadRepository.nextImageSerial() must be implemented.");
  }
}
