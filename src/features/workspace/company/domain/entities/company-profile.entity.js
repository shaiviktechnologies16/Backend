export class CompanyProfileEntity {
  constructor({
    id,
    organizationId,
    companyName,
    logo,
    coverImage,
    tagline,
    website,
    description,
    email,
    phone,
    alternatePhone,
    street,
    area,
    city,
    state,
    country,
    postalCode,
    industry,
    companySize,
    foundedYear,
    businessType,
    timezone,
    currency,
    language,
    linkedin,
    twitter,
    instagram,
    facebook,
    youtube,
    primaryColor,
    secondaryColor,
    accentColor,
    loginHeadlineLine1,
    loginHeadlineLine2,
    loginHeadlineHighlight,
    loginDescription,
    loginFeature1Title,
    loginFeature1Subtitle,
    loginFeature2Title,
    loginFeature2Subtitle,
    loginFeature3Title,
    loginFeature3Subtitle,
    loginFeature1Icon,
    loginFeature2Icon,
    loginFeature3Icon,
    loginCopyright,
    createdAt,
    updatedAt,
  }) {
    this.id = id;
    this.organizationId = organizationId;

    this.companyName = companyName;
    this.logo = logo;
    this.coverImage = coverImage;
    this.tagline = tagline;
    this.website = website;
    this.description = description;

    this.email = email;
    this.phone = phone;
    this.alternatePhone = alternatePhone;

    this.street = street;
    this.area = area;
    this.city = city;
    this.state = state;
    this.country = country;
    this.postalCode = postalCode;

    this.industry = industry;
    this.companySize = companySize;
    this.foundedYear = foundedYear;
    this.businessType = businessType;
    this.timezone = timezone;
    this.currency = currency;
    this.language = language;

    this.linkedin = linkedin;
    this.twitter = twitter;
    this.instagram = instagram;
    this.facebook = facebook;
    this.youtube = youtube;

    this.primaryColor = primaryColor;
    this.secondaryColor = secondaryColor;
    this.accentColor = accentColor;
    this.loginHeadlineLine1 = loginHeadlineLine1;
    this.loginHeadlineLine2 = loginHeadlineLine2;
    this.loginHeadlineHighlight = loginHeadlineHighlight;
    this.loginDescription = loginDescription;
    this.loginFeature1Title = loginFeature1Title;
    this.loginFeature1Subtitle = loginFeature1Subtitle;
    this.loginFeature2Title = loginFeature2Title;
    this.loginFeature2Subtitle = loginFeature2Subtitle;
    this.loginFeature3Title = loginFeature3Title;
    this.loginFeature3Subtitle = loginFeature3Subtitle;
    this.loginFeature1Icon = loginFeature1Icon;
    this.loginFeature2Icon = loginFeature2Icon;
    this.loginFeature3Icon = loginFeature3Icon;
    this.loginCopyright = loginCopyright;

    this.createdAt = createdAt;
    this.updatedAt = updatedAt;

    Object.freeze(this);
  }
}
